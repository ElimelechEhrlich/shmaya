// src/pages/Login.tsx
import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { authService, ALLOWED_USERS } from "../services/authService";

const LOGIN_ERRORS: Record<string, string> = {
  unknown_user: 'יש לבחור משתמש',
  missing_password: 'יש להקליד סיסמה',
  bad_credentials: 'הסיסמה שגויה',
  not_staff: 'המשתמש אינו מורשה במערכת',
  network: 'אין חיבור לשרת — נסה שוב בעוד רגע',
};

export default function Login(): React.ReactElement {
  // נגדיר את ברירת המחדל למשתמש הראשון ברשימה
  const [username, setUsername] = useState<string>('בחר');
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
  if (!ALLOWED_USERS.includes(username)) { setError(LOGIN_ERRORS.unknown_user); return; }
  if (!password) { setError(LOGIN_ERRORS.missing_password); return; }
  setBusy(true);
  const result = await authService.login(username, password);
  setBusy(false);
  if (!result.ok) { setError(LOGIN_ERRORS[result.error] ?? LOGIN_ERRORS.bad_credentials); setPassword(''); return; }
  const redirect = searchParams.get('redirect');
  navigate(redirect || '/admin/dashboard');
};
  return (
    <div className="h-screen w-full flex items-center justify-center bg-slate-900" dir="rtl">
      <div className="bg-white p-10 rounded-2xl shadow-2xl w-full max-w-sm border-b-8 border-blue-600">
        <h1 className="text-3xl font-black text-slate-800 text-center mb-2">התחברות</h1>
        <p className="text-center text-xs text-slate-400 font-bold mb-8">בחר משתמש לכניסה למשרד</p>
        
        <form onSubmit={handleLogin} className="space-y-4">
          
          {/* ✨ סעיף 6: החלפת ה-Input בתיבת בחירה (Select) מהירה ונקייה */}
          <div className="relative">
            <select
              value={username}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setUsername(e.target.value)}
              className={`w-full p-4 rounded-xl border-2 outline-none transition appearance-none bg-slate-50 font-bold text-slate-700 cursor-pointer ${
                error ? 'border-red-500 bg-red-50' : 'border-slate-200 focus:border-slate-800 focus:bg-white'
              }`}
              aria-label="שם משתמש"
            >
              <option key={'בחר'} value={'בחר'}>בחר</option>
              {ALLOWED_USERS.map((user) => (
                <option key={user} value={user}>
                  👤 {user}
                </option>
              ))}
            </select>
            {/* חץ קטן מעוצב עבור ה-select — אותו חץ בדיוק כמו בכל שאר תיבות ה-select באפליקציה */}
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center px-4">
              <svg viewBox="0 0 20 20" fill="#94a3b8" style={{ width: '0.85rem', height: '0.85rem' }}>
                <path d="M5 7l5 6 5-6H5z" />
              </svg>
            </div>
          </div>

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
