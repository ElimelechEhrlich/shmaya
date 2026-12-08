import { supabase } from '../supabaseClient.js';

export const ALLOWED_USERS: string[] = ["מוישי", "יוחנן", "שמוליק"];

// רואים את כל משימות קונטריל, מקובצות לפי עובד. שאר המשתמשים רואים רק את המשויכות אליהם.
export const CONTREAL_MANAGERS: string[] = ["מוישי"];

// מנהל יכול "להציג כ…" עובד אחר: רואה בדיוק מה שהעובד רואה, בלי הסיסמה והקוד שלו.
// זו תצוגה בלבד — הגישה לנתונים היא של המנהל, ופעולות נרשמות בשם המנהל (getActor).
export const VIEW_AS_MANAGERS: string[] = ["מוישי"];

/**
 * כניסה אמיתית דרך Supabase Auth: לכל עובד משתמש עם סיסמה אישית.
 * העובד מקליד שם וסיסמה — כתובת המייל פנימית ולא מוצגת לו. במכשיר חדש נדרש גם
 * קוד שנשלח למייל המשרד (פונקציה staff-device, db/migrations/0033).
 * המשתמשים נוצרים ידנית ב-Supabase (Authentication → Users) עם הכתובות האלה,
 * ו-app_metadata.shmaya_user = השם בעברית (רק service role יכול לקבוע אותו;
 * ה-RLS במסד מאפשר גישה רק למי שיש לו אותו — ראה db/migrations/0031).
 */
export const USER_EMAILS: Record<string, string> = {
  "מוישי": "moishe@shmayas.com",
  "יוחנן": "yochanan@shmayas.com",
  "שמוליק": "shmulik@shmayas.com",
};

const USER_NAME_KEY = 'user_name';

/** השם בעברית מתוך משתמש Supabase, רק אם הוגדר ע"י מנהל (app_metadata) ומופיע ברשימה. */
export function staffNameOf(user: { app_metadata?: Record<string, unknown> } | null | undefined): string | null {
  const name = user?.app_metadata?.shmaya_user;
  return typeof name === 'string' && ALLOWED_USERS.includes(name) ? name : null;
}

export type LoginResult =
  | { ok: true; needsCode: boolean }
  | { ok: false; error: 'unknown_user' | 'bad_credentials' | 'not_staff' | 'network' };

export type DeviceCodeResult =
  | { ok: true }
  | { ok: false; error: 'bad_code' | 'expired' | 'locked' | 'no_code' | 'wait' | 'too_many' | 'email_failed' | 'unauthorized' | 'network'; attemptsLeft?: number; retryInSec?: number };

export interface StaffDevice {
  sessionId: string;
  user: string;
  /** השם שניתן למכשיר; null = אין, ואז מוצג הניחוש (device). */
  deviceName: string | null;
  device: string;
  ip: string | null;
  verifiedAt: string;
  lastActive: string;
  isCurrent: boolean;
}

export type DevicesResult = { ok: true; devices: StaffDevice[] } | { ok: false; error: string };

export interface AuthService {
  /** שם + סיסמה. needsCode = המכשיר עוד לא אומת בקוד מהמייל (db/migrations/0033). */
  login(username: string | null | undefined, password: string): Promise<LoginResult>;
  /** בודק את הסשן השמור (המכשיר זוכר את העובד). מחזיר שם רק אם הסשן גם אומת בקוד. */
  restoreSession(): Promise<string | null>;
  /** יש סשן של עובד במכשיר אבל הוא עוד לא אומת בקוד → שם העובד; אחרת null. */
  pendingVerification(): Promise<string | null>;
  sendDeviceCode(deviceName?: string): Promise<DeviceCodeResult>;
  /** deviceName — השם שהעובד נתן למכשיר (מוצג במסך מכשירים מחוברים). */
  verifyDeviceCode(code: string, deviceName?: string): Promise<DeviceCodeResult>;
  isAuthenticated(): boolean;
  logout(): Promise<void>;
  /** המשתמש שהמסך מוצג עבורו (העובד ש"מוצגים כ…" אצל מנהל, אחרת המחובר). */
  getCurrentUser(): string | null;
  /** מי שבאמת מחובר — לרישום פעולות (updated_by, logs). */
  getActor(): string | null;
  canViewAs(): boolean;
  /** מנהל (המחובר באמת, לא "הצג כ…") — רואה ומנתק מכשירים מחוברים. */
  canManageDevices(): boolean;
  listDevices(): Promise<DevicesResult>;
  revokeDevice(sessionId: string): Promise<{ ok: boolean; error?: string }>;
  renameDevice(sessionId: string, name: string): Promise<{ ok: boolean; error?: string }>;
  getViewAs(): string | null;
  setViewAs(name: string | null): void;
  canDelete(): boolean;
  canEditRestricted(restrictedTo: string | null | undefined): boolean;
  canManageWaitingStatus(): boolean;
  isContrealManager(): boolean;
}

const VIEW_AS_KEY = 'view_as';

/** public.is_staff(): סשן של עובד שאומת בקוד. שגיאת רשת → null (לא ידוע). */
async function sessionIsTrusted(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('is_staff');
  if (error) return null;
  return data === true;
}

async function callStaffDevice(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase.functions.invoke('staff-device', { body });
  if (!error) return data as Record<string, unknown>;
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    try { return await ctx.json(); } catch { /* not json */ }
  }
  return null;
}

function toCodeResult(res: Record<string, unknown> | null): DeviceCodeResult {
  if (!res) return { ok: false, error: 'network' };
  if (res.ok === true) return { ok: true };
  const error = (typeof res.error === 'string' ? res.error : 'network') as Exclude<DeviceCodeResult, { ok: true }>['error'];
  return {
    ok: false,
    error,
    attemptsLeft: typeof res.attemptsLeft === 'number' ? res.attemptsLeft : undefined,
    retryInSec: typeof res.retryInSec === 'number' ? res.retryInSec : undefined,
  };
}

export const authService: AuthService = {
  async login(username: string | null | undefined, password: string): Promise<LoginResult> {
    const cleanUsername: string = username ? username.trim() : "";
    const email = USER_EMAILS[cleanUsername];
    if (!email || !ALLOWED_USERS.includes(cleanUsername)) return { ok: false, error: 'unknown_user' };

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      localStorage.removeItem(USER_NAME_KEY);
      return { ok: false, error: error?.status === 400 || error?.status === 401 ? 'bad_credentials' : (error ? 'network' : 'bad_credentials') };
    }
    // הסיסמה נכונה אבל המשתמש לא הוגדר כעובד (או הוגדר כעובד אחר) — לא נכנסים
    if (staffNameOf(data.user) !== cleanUsername) {
      await supabase.auth.signOut({ scope: 'local' });
      localStorage.removeItem(USER_NAME_KEY);
      return { ok: false, error: 'not_staff' };
    }
    const trusted = await sessionIsTrusted();
    if (trusted === false) return { ok: true, needsCode: true };
    localStorage.setItem(USER_NAME_KEY, cleanUsername);
    return { ok: true, needsCode: false };
  },

  async restoreSession(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    let name = staffNameOf(data.session?.user);
    // סשן שלא אומת בקוד לא נכנס. שגיאת רשת לא מוציאה מהמערכת — הנתונים מוגנים ב-RLS בכל מקרה.
    if (name && (await sessionIsTrusted()) === false) name = null;
    if (name) localStorage.setItem(USER_NAME_KEY, name);
    else localStorage.removeItem(USER_NAME_KEY);
    return name;
  },

  async pendingVerification(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    const name = staffNameOf(data.session?.user);
    if (!name) return null;
    return (await sessionIsTrusted()) === false ? name : null;
  },

  async sendDeviceCode(deviceName?: string): Promise<DeviceCodeResult> {
    return toCodeResult(await callStaffDevice({ action: 'send', deviceName }));
  },

  async verifyDeviceCode(code: string, deviceName?: string): Promise<DeviceCodeResult> {
    const result = toCodeResult(await callStaffDevice({ action: 'verify', code, deviceName }));
    if (result.ok) {
      const { data } = await supabase.auth.getSession();
      const name = staffNameOf(data.session?.user);
      if (name) localStorage.setItem(USER_NAME_KEY, name);
    }
    return result;
  },

  // שם מקומי קיים רק אחרי כניסה מוצלחת / סשן שאומת ב-restoreSession.
  // זו רק תצוגה — הגישה לנתונים נאכפת ב-Supabase (RLS), לא כאן.
  isAuthenticated(): boolean {
    return !!this.getCurrentUser();
  },

  async logout(): Promise<void> {
    localStorage.removeItem(USER_NAME_KEY);
    localStorage.removeItem(VIEW_AS_KEY);
    localStorage.removeItem('is_authenticated'); // שארית מהכניסה הישנה
    // local: מנתק רק את המכשיר הזה. ברירת המחדל (global) הייתה מנתקת את העובד מכל המכשירים
    // שלו, וכל אחד מהם היה צריך שוב קוד מהמייל.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  },

  getCurrentUser(): string | null {
    return this.getViewAs() ?? this.getActor();
  },

  getActor(): string | null {
    const name = localStorage.getItem(USER_NAME_KEY);
    return name && ALLOWED_USERS.includes(name) ? name : null;
  },

  canViewAs(): boolean {
    const actor = this.getActor();
    return !!actor && VIEW_AS_MANAGERS.includes(actor);
  },

  canManageDevices(): boolean {
    return this.canViewAs();
  },

  async listDevices(): Promise<DevicesResult> {
    const res = await callStaffDevice({ action: 'list_devices' });
    if (!res || res.ok !== true || !Array.isArray(res.devices)) {
      return { ok: false, error: typeof res?.error === 'string' ? res.error : 'network' };
    }
    const current = res.currentSessionId;
    const devices = (res.devices as Record<string, unknown>[]).map(d => ({
      sessionId: String(d.sessionId),
      user: String(d.user ?? ''),
      deviceName: typeof d.deviceName === 'string' && d.deviceName ? d.deviceName : null,
      device: String(d.device ?? ''),
      ip: typeof d.ip === 'string' ? d.ip : null,
      verifiedAt: String(d.verifiedAt ?? ''),
      lastActive: String(d.lastActive ?? ''),
      isCurrent: d.sessionId === current,
    }));
    return { ok: true, devices };
  },

  async revokeDevice(sessionId: string): Promise<{ ok: boolean; error?: string }> {
    const res = await callStaffDevice({ action: 'revoke_device', sessionId });
    if (res?.ok === true) return { ok: true };
    return { ok: false, error: typeof res?.error === 'string' ? res.error : 'network' };
  },

  async renameDevice(sessionId: string, name: string): Promise<{ ok: boolean; error?: string }> {
    const res = await callStaffDevice({ action: 'rename_device', sessionId, name });
    if (res?.ok === true) return { ok: true };
    return { ok: false, error: typeof res?.error === 'string' ? res.error : 'network' };
  },

  getViewAs(): string | null {
    if (!this.canViewAs()) return null;
    const name = localStorage.getItem(VIEW_AS_KEY);
    return name && ALLOWED_USERS.includes(name) && name !== this.getActor() ? name : null;
  },

  setViewAs(name: string | null): void {
    if (name && this.canViewAs() && ALLOWED_USERS.includes(name) && name !== this.getActor()) {
      localStorage.setItem(VIEW_AS_KEY, name);
    } else {
      localStorage.removeItem(VIEW_AS_KEY);
    }
  },

  canDelete(): boolean {
    const user = this.getCurrentUser();
    if (user === 'יוחנן' || user === 'שמוליק') return false;
    return true;
  },

  canEditRestricted(restrictedTo: string | null | undefined): boolean {
    if (!restrictedTo) return true;
    return this.getCurrentUser() === restrictedTo;
  },

  canManageWaitingStatus(): boolean {
    const user = this.getCurrentUser();
    return user === 'שמוליק' || user === 'מוישי';
  },

  isContrealManager(): boolean {
    const user = this.getCurrentUser();
    return !!user && CONTREAL_MANAGERS.includes(user);
  },
};
