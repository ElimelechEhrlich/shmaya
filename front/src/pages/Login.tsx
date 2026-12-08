// src/pages/Login.tsx
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { authService, type DeviceCodeResult } from "../services/authService";
import { guessDeviceName } from "../utils/guessDeviceName";

const LOGIN_ERRORS: Record<string, string> = {
  missing_user: 'יש להקליד שם משתמש',
  missing_password: 'יש להקליד סיסמה',
  // שם לא מוכר וסיסמה שגויה מקבלים אותה הודעה — כדי לא לגלות אילו שמות קיימים
  bad_credentials: 'שם המשתמש או הסיסמה שגויים',
  not_staff: 'המשתמש אינו מורשה במערכת',
  network: 'אין חיבור לשרת — נסה שוב בעוד רגע',
};

function codeErrorText(r: Exclude<DeviceCodeResult, { ok: true }>): string {
  switch (r.error) {
    case 'bad_code': return r.attemptsLeft != null ? `הקוד שגוי (נותרו ${r.attemptsLeft} ניסיונות)` : 'הקוד שגוי';
    case 'expired': return 'תוקף הקוד פג — שלח קוד חדש';
    case 'locked': return 'יותר מדי ניסיונות — שלח קוד חדש';
    case 'no_code': return 'עוד לא נשלח קוד — לחץ "שלח קוד חדש"';
    case 'wait': return `קוד כבר נשלח. אפשר לשלוח קוד חדש בעוד ${r.retryInSec ?? 60} שניות`;
    case 'too_many': return 'נשלחו יותר מדי קודים — חזור והתחבר מחדש';
    case 'email_failed': return 'שליחת המייל נכשלה — נסה שוב בעוד רגע';
    case 'unauthorized': return 'החיבור פג — חזור והתחבר מחדש';
    default: return LOGIN_ERRORS.network;
  }
}

const inputClass = (error: string | null): string =>
  `w-full p-4 rounded-xl border-2 outline-none transition bg-slate-50 font-bold text-slate-700 ${
    error ? 'border-red-500 bg-red-50' : 'border-slate-200 focus:border-slate-800 focus:bg-white'
  }`;

export default function Login(): React.ReactElement {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [deviceName, setDeviceName] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const goIn = useCallback(() => {
    navigate(searchParams.get('redirect') || '/admin/dashboard', { replace: true });
  }, [navigate, searchParams]);

  const sendCode = useCallback(async (name?: string) => {
    setError(null);
    setInfo(null);
    const r = await authService.sendDeviceCode(name);
    if (r.ok) setInfo('שלחנו קוד בן 6 ספרות למייל המשרד');
    else if (r.error === 'wait') setInfo(codeErrorText(r));
    else setError(codeErrorText(r));
  }, []);

  const startCodeStep = useCallback(async (name: string) => {
    setUsername(name);
    setPassword('');
    setCode('');
    setStep('code');
    const guess = await guessDeviceName().catch(() => '');
    setDeviceName(prev => prev || guess);
    await sendCode(guess);
  }, [sendCode]);

  // "המכשיר זוכר": סשן שמור ומאומת → נכנסים ישר. סשן בלי קוד → ממשיכים לשלב הקוד.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const name = await authService.restoreSession();
      if (cancelled) return;
      if (name) { goIn(); return; }
      const pending = await authService.pendingVerification();
      if (!cancelled && pending) await startCodeStep(pending);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [goIn, startCodeStep]);

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const name = username.trim();
    if (!name) { setError(LOGIN_ERRORS.missing_user); return; }
    if (!password) { setError(LOGIN_ERRORS.missing_password); return; }
    setBusy(true);
    const result = await authService.login(name, password);
    setBusy(false);
    if (!result.ok) { setError(result.error === 'unknown_user' ? LOGIN_ERRORS.bad_credentials : (LOGIN_ERRORS[result.error] ?? LOGIN_ERRORS.bad_credentials)); setPassword(''); return; }
    if (result.needsCode) { await startCodeStep(name); return; }
    goIn();
  };

  const handleVerify = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) { setError('יש להקליד את 6 הספרות מהמייל'); return; }
    if (!deviceName.trim()) { setError('יש לתת שם למכשיר'); return; }
    setBusy(true);
    const r = await authService.verifyDeviceCode(clean, deviceName.trim());
    setBusy(false);
    if (r.ok) { goIn(); return; }
    setCode('');
    setError(codeErrorText(r));
  };

  const handleResend = async () => {
    setBusy(true);
    await sendCode(deviceName.trim() || undefined);
    setBusy(false);
  };

  const backToPassword = async () => {
    await authService.logout();
    setStep('password');
    setCode('');
    setError(null);
    setInfo(null);
  };

  return (
    <div className="h-screen w-full flex items-center justify-center bg-slate-900" dir="rtl">
      <div className="bg-white p-10 rounded-2xl shadow-2xl w-full max-w-sm border-b-8 border-blue-600">
        <h1 className="text-3xl font-black text-slate-800 text-center mb-2">התחברות</h1>

        {step === 'password' ? (
          <>
            <p className="text-center text-xs text-slate-400 font-bold mb-8">הקלד שם משתמש וסיסמה</p>
            <form onSubmit={handleLogin} className="space-y-4">
              <input
                type="text"
                value={username}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUsername(e.target.value)}
                placeholder="שם משתמש"
                aria-label="שם משתמש"
                autoComplete="username"
                className={inputClass(error)}
              />
              <input
                type="password"
                value={password}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
                placeholder="סיסמה"
                aria-label="סיסמה"
                autoComplete="current-password"
                className={inputClass(error)}
              />
              {error && <p className="text-red-500 text-xs font-bold text-center" role="alert">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full bg-slate-800 text-white py-4 rounded-xl font-black text-sm hover:bg-slate-700 transition cursor-pointer shadow-md disabled:opacity-60 disabled:cursor-wait"
              >
                {busy ? 'מתחבר…' : 'כניסה למערכת'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="text-center text-xs text-slate-400 font-bold mb-2">מכשיר חדש — נדרש אימות חד-פעמי</p>
            <p className="text-center text-sm text-slate-600 font-bold mb-6">{username}</p>
            <form onSubmit={handleVerify} className="space-y-4">
              {info && <p className="text-blue-600 text-xs font-bold text-center" role="status">{info}</p>}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="קוד מהמייל"
                aria-label="קוד מהמייל"
                dir="ltr"
                className={`${inputClass(error)} text-center ${code ? 'tracking-[0.5em] text-xl' : ''}`}
              />
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">שם המכשיר (למשל: הגלקסי של אלימלך)</span>
                <input
                  type="text"
                  value={deviceName}
                  maxLength={60}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDeviceName(e.target.value)}
                  aria-label="שם המכשיר"
                  className={`${inputClass(null)} p-3 text-sm`}
                />
              </label>
              {error && <p className="text-red-500 text-xs font-bold text-center" role="alert">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full bg-slate-800 text-white py-4 rounded-xl font-black text-sm hover:bg-slate-700 transition cursor-pointer shadow-md disabled:opacity-60 disabled:cursor-wait"
              >
                {busy ? 'בודק…' : 'אישור'}
              </button>
              <div className="flex justify-between text-xs font-bold">
                <button type="button" onClick={handleResend} disabled={busy} className="text-blue-600 hover:underline cursor-pointer disabled:opacity-60">
                  שלח קוד חדש
                </button>
                <button type="button" onClick={backToPassword} disabled={busy} className="text-slate-500 hover:underline cursor-pointer disabled:opacity-60">
                  חזרה
                </button>
              </div>
              <p className="text-center text-[11px] text-slate-400">הקוד נדרש רק בפעם הראשונה במכשיר הזה</p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
