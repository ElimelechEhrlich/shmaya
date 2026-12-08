// src/pages/Login.tsx
import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { authService } from "../services/authService";

const LOGIN_ERRORS: Record<string, string> = {
  missing_user: 'יש להקליד שם משתמש',
  missing_password: 'יש להקליד סיסמה',
  // שם לא מוכר וסיסמה שגויה מקבלים אותה הודעה — כדי לא לגלות אילו שמות קיימים
  bad_credentials: 'שם המשתמש או הסיסמה שגויים',
  not_staff: 'המשתמש אינו מורשה במערכת',
  network: 'אין חיבור לשרת — נסה שוב בעוד רגע',
};

export default function Login(): React.ReactElement {
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // "המכשיר זוכר": אם כבר יש סשן שמור של עובד — נכנסים ישר בלי שם וסיסמה
  useEffect(() => {
    let cancelled = false;
    authService.restoreSession().then(name => {
      if (!cancelled && name) navigate(searchParams.get('redirect') || '/admin/dashboard', { replace: true });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [navigate, searchParams]);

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
  const redirect = searchParams.get('redirect');
  navigate(redirect || '/admin/dashboard');
};
  return (
    <div className="h-screen w-full flex items-center justify-center bg-slate-900" dir="rtl">
      <div className="bg-white p-10 rounded-2xl shadow-2xl w-full max-w-sm border-b-8 border-blue-600">
        <h1 className="text-3xl font-black text-slate-800 text-center mb-2">התחברות</h1>
        <p className="text-center text-xs text-slate-400 font-bold mb-8">הקלד שם משתמש וסיסמה</p>
        
        <form onSubmit={handleLogin} className="space-y-4">
          
          <input
            type="text"
            value={username}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUsername(e.target.value)}
            placeholder="שם משתמש"
            aria-label="שם משתמש"
            autoComplete="username"
            className={`w-full p-4 rounded-xl border-2 outline-none transition bg-slate-50 font-bold text-slate-700 ${
              error ? 'border-red-500 bg-red-50' : 'border-slate-200 focus:border-slate-800 focus:bg-white'
            }`}
          />

          <input
            type="password"
            value={password}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            placeholder="סיסמה"
            aria-label="סיסמה"
            autoComplete="current-password"
            className={`w-full p-4 rounded-xl border-2 outline-none transition bg-slate-50 font-bold text-slate-700 ${
              error ? 'border-red-500 bg-red-50' : 'border-slate-200 focus:border-slate-800 focus:bg-white'
            }`}
          />

          {error && (
            <p className="text-red-500 text-xs font-bold text-center" role="alert">
              {error}
            </p>
          )}
          
          <button 
            type="submit" 
            disabled={busy}
            className="w-full bg-slate-800 text-white py-4 rounded-xl font-black text-sm hover:bg-slate-700 transition cursor-pointer shadow-md disabled:opacity-60 disabled:cursor-wait"
          >
            {busy ? 'מתחבר…' : 'כניסה למערכת'}
          </button>
        </form>
      </div>
    </div>
  );
}
