// Supabase Edge Function: staff-device
//
// אימות מכשיר בקוד במייל — רק בפעם הראשונה בכל מכשיר (ראה db/migrations/0033).
// אחרי שם + סיסמה יש לעובד סשן, אבל public.is_staff() לא מכיר בו עד שהקוד מאומת.
//
// POST { action } עם Authorization: Bearer <JWT של העובד>:
//   status            → { ok, trusted }
//   send { deviceName? } → שולח קוד בן 6 ספרות ל-NOTIFICATION_EMAIL (אותה כתובת של "נוסף לקוח חדש")
//   verify { code }   → אם נכון: הסשן נרשם ב-staff_sessions → { ok, trusted: true }
// ניהול מכשירים (0034) — רק מנהל (MANAGERS) ממכשיר מאומת:
//   list_devices              → { ok, currentSessionId, devices: [{ sessionId, user, userAgent, ip, verifiedAt, lastActive }] }
//   revoke_device { sessionId } → מנתק את המכשיר (מוחק את הסשן; כניסה חוזרת דורשת סיסמה + קוד)
//   rename_device { sessionId, name } → שם חדש למכשיר (0035)
// verify מקבל גם deviceName — השם שהעובד נתן למכשיר בשלב הקוד.
//
// הגבלות: קוד תקף 10 דקות; 5 ניסיונות לקוד; מינימום 60 שניות בין שליחות;
// עד 5 שליחות לסשן (אחר כך צריך להתחבר מחדש). רק hash של הקוד נשמר.
//
// Secrets: RESEND_API_KEY, NOTIFICATION_EMAIL, EMAIL_FROM (רשות, כמו ב-notify-new-customer) (+ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY האוטומטיים).
// פריסה עם אימות JWT רגיל (verify_jwt: true).

import { createClient } from "npm:@supabase/supabase-js@2";

const SHMAYA_USERS = ["מוישי", "יוחנן", "שמוליק"];
// מי מנהל את המכשירים — כמו VIEW_AS_MANAGERS באתר
const MANAGERS = ["מוישי"];
const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 5;
const RESEND_GAP_MS = 60 * 1000;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function jwtSessionId(token: string): string | null {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4)));
    return typeof claims.session_id === "string" && /^[0-9a-f-]{36}$/i.test(claims.session_id) ? claims.session_id : null;
  } catch {
    return null;
  }
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function newCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, "0");
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** שם מכשיר מהדפדפן: טקסט פשוט, עד 60 תווים. */
function cleanDeviceName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  // בלי תווי בקרה ובלי < > ; רווחים מצטמצמים לרווח אחד
  const printable = Array.from(v).filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127 && ch !== "<" && ch !== ">").join("");
  const name = printable.replace(/\s+/g, " ").trim().slice(0, 60);
  return name || null;
}

/** ניחוש סוג המכשיר מה-User-Agent. לא אמין (Chrome בטלפון במצב "אתר למחשב" מדווח Linux),
 *  ולכן השם שהעובד נותן למכשיר קודם לו. */
function describeDevice(ua: string): string {
  const os = /iPhone/.test(ua) ? "אייפון" : /iPad/.test(ua) ? "אייפד" : /Android/.test(ua) ? "אנדרואיד"
    : /Windows/.test(ua) ? "מחשב Windows" : /Mac OS X/.test(ua) ? "מחשב Mac"
    : /Linux/.test(ua) ? "Linux (מחשב, או טלפון במצב \"אתר למחשב\")" : "מכשיר לא מזוהה";
  const browser = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os}, ${browser}` : os;
}

async function sendEmail(user: string, code: string, device: string): Promise<boolean> {
  const key = Deno.env.get("RESEND_API_KEY");
  const to = Deno.env.get("NOTIFICATION_EMAIL");
  if (!key || !to) {
    console.error("staff-device: missing RESEND_API_KEY / NOTIFICATION_EMAIL");
    return false;
  }
  const html = `
    <div dir="rtl" style="font-family: Arial, sans-serif; font-size: 16px; color: #1a1a1a;">
      <p><strong>${escapeHtml(user)}</strong> מתחבר/ת לשמעיה ממכשיר חדש (${escapeHtml(device)}).</p>
      <p>קוד הכניסה:</p>
      <p style="font-size: 32px; font-weight: bold; letter-spacing: 6px; direction: ltr; text-align: right;">${code}</p>
      <p style="color: #64748b; font-size: 13px;">הקוד תקף ל-10 דקות. אם לא ידוע לכם על הכניסה הזו — אל תמסרו את הקוד.</p>
    </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("EMAIL_FROM") || "שמעיה - מערכת ניהול משימות <onboarding@resend.dev>",
      to: to.split(",").map((e) => e.trim()),
      subject: `קוד כניסה לשמעיה — ${user}`,
      html,
    }),
  });
  if (!res.ok) console.error("staff-device: Resend error", res.status, await res.text());
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return json({ ok: false, error: "unauthorized" }, 401);
  const { data, error } = await db.auth.getUser(token);
  const user = data?.user;
  const name = (user?.app_metadata as Record<string, unknown> | undefined)?.shmaya_user;
  const sessionId = jwtSessionId(token);
  if (error || !user || typeof name !== "string" || !SHMAYA_USERS.includes(name) || !sessionId) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let body: { action?: string; code?: string; sessionId?: string; name?: string; deviceName?: string } = {};
  try { body = await req.json(); } catch { /* empty body */ }

  const { data: trustedRow } = await db.from("staff_sessions").select("session_id")
    .eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();

  if (body.action === "list_devices" || body.action === "revoke_device" || body.action === "rename_device") {
    if (!trustedRow || !MANAGERS.includes(name)) return json({ ok: false, error: "forbidden" }, 403);
    if (body.action === "rename_device") {
      const target = String(body.sessionId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(target)) return json({ ok: false, error: "bad_request" }, 400);
      const { data: renamed, error: rnErr } = await db.from("staff_sessions")
        .update({ device_name: cleanDeviceName(body.name) }).eq("session_id", target).select("session_id");
      if (rnErr) { console.error("staff-device: rename", rnErr); return json({ ok: false, error: "server" }, 500); }
      return json({ ok: true, renamed: (renamed ?? []).length > 0 });
    }
    if (body.action === "revoke_device") {
      const target = String(body.sessionId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(target)) return json({ ok: false, error: "bad_request" }, 400);
      if (target === sessionId) return json({ ok: false, error: "own_device" }, 400);
      const { data: revoked, error: rvErr } = await db.rpc("revoke_staff_device", { target });
      if (rvErr) { console.error("staff-device: revoke", rvErr); return json({ ok: false, error: "server" }, 500); }
      return json({ ok: true, revoked: revoked === true });
    }
    await db.rpc("cleanup_staff_sessions");
    const { data: rows, error: lsErr } = await db.rpc("list_staff_devices");
    if (lsErr) { console.error("staff-device: list", lsErr); return json({ ok: false, error: "server" }, 500); }
    return json({
      ok: true,
      currentSessionId: sessionId,
      devices: (rows ?? []).map((r: Record<string, unknown>) => ({
        sessionId: r.session_id, user: r.shmaya_user, deviceName: r.device_name ?? null, userAgent: r.user_agent ?? "", ip: r.ip ?? null,
        device: describeDevice(String(r.user_agent ?? "")), verifiedAt: r.verified_at, lastActive: r.last_active,
      })),
    });
  }

  if (trustedRow) return json({ ok: true, trusted: true });

  switch (body.action) {
    case "status":
      return json({ ok: true, trusted: false });

    case "send": {
      const { data: row } = await db.from("staff_device_codes").select("*").eq("session_id", sessionId).maybeSingle();
      const now = Date.now();
      if (row && now - new Date(row.last_sent_at).getTime() < RESEND_GAP_MS) {
        return json({ ok: false, error: "wait", retryInSec: Math.ceil((RESEND_GAP_MS - (now - new Date(row.last_sent_at).getTime())) / 1000) }, 429);
      }
      if (row && row.sent_count >= MAX_SENDS) return json({ ok: false, error: "too_many" }, 429);

      const code = newCode();
      const { error: upErr } = await db.from("staff_device_codes").upsert({
        session_id: sessionId,
        user_id: user.id,
        code_hash: await sha256(`${sessionId}:${code}`),
        expires_at: new Date(now + CODE_TTL_MS).toISOString(),
        attempts: 0,
        sent_count: (row?.sent_count ?? 0) + 1,
        last_sent_at: new Date(now).toISOString(),
      });
      if (upErr) {
        console.error("staff-device: upsert", upErr);
        return json({ ok: false, error: "server" }, 500);
      }
      // ניחוש מהדפדפן (בודק גם מסך מגע) עדיף על ה-User-Agent לבדו
      const device = cleanDeviceName(body.deviceName) ?? describeDevice(req.headers.get("user-agent") ?? "");
      const sent = await sendEmail(name, code, device);
      return sent ? json({ ok: true, sent: true }) : json({ ok: false, error: "email_failed" }, 502);
    }

    case "verify": {
      const code = String(body.code ?? "").replace(/\D/g, "");
      const { data: row } = await db.from("staff_device_codes").select("*").eq("session_id", sessionId).maybeSingle();
      if (!row) return json({ ok: false, error: "no_code" }, 400);
      if (new Date(row.expires_at).getTime() < Date.now()) return json({ ok: false, error: "expired" }, 400);
      if (row.attempts >= MAX_ATTEMPTS) return json({ ok: false, error: "locked" }, 429);

      // עדכון מותנה (eq attempts): בקשות מקבילות לא יכולות לנצל את אותו ניסיון פעמיים
      const { data: counted } = await db.from("staff_device_codes").update({ attempts: row.attempts + 1 })
        .eq("session_id", sessionId).eq("attempts", row.attempts).select("session_id");
      if (!counted?.length) return json({ ok: false, error: "bad_code", attemptsLeft: MAX_ATTEMPTS - row.attempts - 1 }, 400);
      if (code.length !== 6 || !safeEqual(await sha256(`${sessionId}:${code}`), row.code_hash)) {
        const left = MAX_ATTEMPTS - row.attempts - 1;
        return json({ ok: false, error: left > 0 ? "bad_code" : "locked", attemptsLeft: left }, 400);
      }

      const { error: insErr } = await db.from("staff_sessions").upsert({
        session_id: sessionId,
        user_id: user.id,
        shmaya_user: name,
        user_agent: (req.headers.get("user-agent") ?? "").slice(0, 300),
        device_name: cleanDeviceName(body.deviceName),
      });
      if (insErr) {
        console.error("staff-device: trust", insErr);
        return json({ ok: false, error: "server" }, 500);
      }
      await db.from("staff_device_codes").delete().eq("session_id", sessionId);
      return json({ ok: true, trusted: true });
    }

    default:
      return json({ ok: false, error: "unknown_action" }, 400);
  }
});
