// src/pages/Devices.tsx
// מכשירים מחוברים: כל מכשיר שאומת בקוד מהמייל ועדיין מחובר (db/migrations/0033, 0034).
// רק מנהל (authService.canManageDevices) — הבדיקה האמיתית בפונקציה staff-device.
import React, { useCallback, useEffect, useState } from 'react';
import { authService, type StaffDevice } from '../services/authService';
import { useModal } from '../contexts/ModalContext';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function deviceIcon(device: string): string {
  return /אייפון|אנדרואיד|אייפד/.test(device) ? '📱' : '💻';
}

export default function Devices(): React.ReactElement {
  const modal = useModal();
  const [devices, setDevices] = useState<StaffDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const allowed = authService.canManageDevices();

  const load = useCallback(async () => {
    setError(null);
    const r = await authService.listDevices();
    if (r.ok) setDevices(r.devices);
    else setError(r.error === 'forbidden' ? 'אין הרשאה לניהול מכשירים' : 'לא ניתן לטעון את רשימת המכשירים — נסה שוב');
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    authService.listDevices().then(r => {
      if (cancelled) return;
      if (r.ok) setDevices(r.devices);
      else setError(r.error === 'forbidden' ? 'אין הרשאה לניהול מכשירים' : 'לא ניתן לטעון את רשימת המכשירים — נסה שוב');
    });
    return () => { cancelled = true; };
  }, [allowed]);

  const revoke = async (d: StaffDevice) => {
    const ok = await modal.confirm(
      `לנתק את המכשיר של ${d.user} (${d.device})? כדי להתחבר ממנו שוב יידרשו סיסמה וקוד מהמייל.`,
      'ניתוק מכשיר',
    );
    if (!ok) return;
    setBusyId(d.sessionId);
    const r = await authService.revokeDevice(d.sessionId);
    setBusyId(null);
    if (!r.ok) { setError('הניתוק נכשל — נסה שוב'); return; }
    await load();
  };

  const saveName = async () => {
    if (!editing) return;
    setBusyId(editing.id);
    const r = await authService.renameDevice(editing.id, editing.name.trim());
    setBusyId(null);
    if (!r.ok) { setError('שמירת השם נכשלה — נסה שוב'); return; }
    setEditing(null);
    await load();
  };

  if (!allowed) {
    return <div className="p-8 text-slate-500 font-bold" dir="rtl">אין הרשאה לניהול מכשירים</div>;
  }

  return (
    <div className="p-4 md:p-8 space-y-4" dir="rtl">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-black text-slate-800">מכשירים מחוברים</h2>
          <p className="text-sm text-slate-500 mt-1">כל מכשיר שאומת בקוד מהמייל ועדיין מחובר. ניתוק מחייב סיסמה וקוד חדש כדי להתחבר שוב.</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="text-sm font-bold text-blue-600 border border-blue-200 hover:bg-blue-50 px-4 py-2 rounded-xl transition cursor-pointer"
        >
          ⟳ רענון
        </button>
      </div>

      {error && <p className="text-red-600 text-sm font-bold" role="alert">{error}</p>}

      {devices === null && !error && (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {devices && devices.length === 0 && <p className="text-slate-500 italic">אין מכשירים מחוברים</p>}

      {devices && devices.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm divide-y divide-slate-100">
          {devices.map(d => (
            <div key={d.sessionId} className="flex items-center gap-4 p-4 flex-wrap" data-testid="device-row">
              <div className="text-2xl" aria-hidden>{deviceIcon(d.deviceName ?? d.device)}</div>
              <div className="flex-1 min-w-[12rem]">
                {editing?.id === d.sessionId ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-800">{d.user} ·</span>
                    <input
                      autoFocus
                      value={editing.name}
                      maxLength={60}
                      onChange={e => setEditing({ id: d.sessionId, name: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditing(null); }}
                      aria-label="שם המכשיר"
                      className="border-2 border-slate-200 focus:border-slate-800 outline-none rounded-lg px-2 py-1 text-sm font-bold text-slate-700 min-w-[12rem]"
                    />
                    <button type="button" onClick={saveName} disabled={busyId === d.sessionId} className="text-xs font-bold text-white bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-60">שמור</button>
                    <button type="button" onClick={() => setEditing(null)} className="text-xs font-bold text-slate-500 hover:underline cursor-pointer">ביטול</button>
                  </div>
                ) : (
                  <p className="font-bold text-slate-800">
                    {d.user}
                    <span className="font-normal text-slate-500"> · {d.deviceName ?? d.device}</span>
                    {!d.deviceName && <span className="text-[11px] font-normal text-slate-400"> (זוהה אוטומטית — ייתכן שלא מדויק)</span>}
                    {d.isCurrent && <span className="mr-2 text-[11px] font-bold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">המכשיר הזה</span>}
                    <button
                      type="button"
                      onClick={() => setEditing({ id: d.sessionId, name: d.deviceName ?? '' })}
                      className="mr-2 text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                    >
                      ✏️ שנה שם
                    </button>
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  פעיל לאחרונה <bdi>{formatDate(d.lastActive)}</bdi> · אומת <bdi>{formatDate(d.verifiedAt)}</bdi>
                  {d.ip && <> · כתובת <bdi dir="ltr">{d.ip}</bdi></>}
                </p>
              </div>
              {!d.isCurrent && (
                <button
                  type="button"
                  onClick={() => revoke(d)}
                  disabled={busyId === d.sessionId}
                  className="text-xs font-bold text-red-600 border border-red-200 hover:bg-red-50 px-3 py-2 rounded-lg transition cursor-pointer disabled:opacity-60"
                >
                  {busyId === d.sessionId ? 'מנתק…' : 'נתק'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
