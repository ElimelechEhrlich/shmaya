// src/comps/Header.tsx
import React, { useState } from 'react';
import { useLocation, useNavigate } from "react-router";
import { authService, ALLOWED_USERS } from '../services/authService';

interface HeaderProps { onMenuClick?: () => void; }
export default function Header({ onMenuClick }: HeaderProps):React.ReactElement {

  const location = useLocation();
  const navigate = useNavigate();
  
  // ניהול הסטייט של החלונית הנפתחת
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  
  // מי שמחובר באמת (ברירת מחדל: "אורח"), ואצל מנהל — העובד ש"מוצגים כ…" אם נבחר
  const userName: string = authService.getActor() || 'אורח';
  const viewAs: string | null = authService.getViewAs();
  const viewAsOptions: string[] = authService.canViewAs() ? ALLOWED_USERS.filter(u => u !== userName) : [];

  // החלפת תצוגה: טעינה מחדש כדי שכל המסכים יחושבו מחדש לפי העובד שנבחר
  const switchView = (name: string | null) => {
    authService.setViewAs(name);
    window.location.assign('/admin/dashboard');
  };
  
  // הגדרת טיפוס חזרה מפורש של מחרוזת (string) לפונקציית הכותרת
  const getTitle = (): string => {
    const path = location.pathname;
    if (path.includes('/customers/') && !path.includes('/customers/new')) return `פרטי לקוח`;
    if (path.includes('/tasks/')) return `פרטי משימה`;
    if (path.includes('dashboard')) return 'לוח בקרה';
    if (path.includes('customers')) return 'לקוחות';
    if (path.includes('tasks')) return 'ניהול משימות';
    if (path.includes('logs')) return 'יומן פעולות';
    if (path.includes('devices')) return 'מכשירים מחוברים';
    return 'מערכת ניהול';
  };

  // פונקציית התנתקות מהמערכת
  const handleLogout = async () => {
    await authService.logout();
    navigate('/');
  };
  

  return (
    <header className="h-20 bg-white shadow-sm flex items-center justify-between px-8 border-b border-slate-200 relative z-30">
<button
    onClick={onMenuClick}
    className="md:hidden p-2 rounded-lg hover:bg-slate-100 transition"
>
    <span className="text-2xl">☰</span>
</button>

      <h1 className="text-2xl font-bold text-slate-800">{getTitle()}</h1>
      
      {/* אזור הפרופיל - הופך למיכל יחסי עבור ה-Dropdown */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          className="flex items-center gap-3 hover:bg-slate-50 p-2 rounded-xl transition cursor-pointer select-none text-right border border-transparent hover:border-slate-100"
        >
          <div>
            <p className="text-sm font-bold text-slate-800 leading-none">{userName}</p>
            <p className={`text-xs mt-1 flex items-center gap-1 justify-end ${viewAs ? 'text-amber-600 font-bold' : 'text-slate-500'}`}>
              {viewAs ? `מציג כ־${viewAs}` : 'מחובר כעת'} <span className="text-[9px] text-slate-400">{isDropdownOpen ? '▲' : '▼'}</span>
            </p>
          </div>
          {/* "עיגול" תמונת פרופיל עם האות הראשונה */}
          <div className="w-10 h-10 bg-blue-600 text-white rounded-full flex items-center justify-center font-bold shadow-sm">
            {userName.charAt(0)}
          </div>
        </button>

        {/* חלונית ה-Dropdown (סעיף 9) */}
        {isDropdownOpen && (
          <>
            {/* שכבת הגנה שקופה שסוגרת את החלונית בלחיצה בכל מקום מחוצה לה */}
            <div 
              className="fixed inset-0 z-40 cursor-default" 
              onClick={() => setIsDropdownOpen(false)} 
            />
            
            {/* תיבת התפריט */}
            <div className="absolute left-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-50 text-slate-800 animate-in fade-in slide-in-from-top-1 duration-100" dir="rtl">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wide border-b border-slate-100 pb-2 mb-1.5 px-2">
                אפשרויות חשבון
              </div>
              {viewAsOptions.length > 0 && (
                <div className="border-b border-slate-100 pb-1.5 mb-1.5">
                  <div className="text-[10px] font-bold text-slate-400 px-2 pb-1">הצג כמו שהעובד רואה</div>
                  {viewAsOptions.map(name => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => switchView(name)}
                      className={`w-full text-right text-xs font-bold p-2 rounded-lg transition cursor-pointer flex items-center gap-2 ${viewAs === name ? 'bg-amber-50 text-amber-700' : 'text-slate-700 hover:bg-slate-50'}`}
                    >
                      <span>👁</span> {name}{viewAs === name ? ' ✓' : ''}
                    </button>
                  ))}
                  {viewAs && (
                    <button
                      type="button"
                      onClick={() => switchView(null)}
                      className="w-full text-right text-xs font-bold text-blue-600 hover:bg-blue-50 p-2 rounded-lg transition cursor-pointer flex items-center gap-2"
                    >
                      <span>↺</span> חזרה לתצוגה שלי
                    </button>
                  )}
                </div>
              )}
              {authService.canManageDevices() && (
                <button
                  type="button"
                  onClick={() => { setIsDropdownOpen(false); navigate('/admin/devices'); }}
                  className="w-full text-right text-xs font-bold text-slate-700 hover:bg-slate-50 p-2 rounded-lg transition cursor-pointer flex items-center gap-2"
                >
                  <span>💻</span> מכשירים מחוברים
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="w-full text-right text-xs font-bold text-red-600 hover:bg-red-50 p-2 rounded-lg transition cursor-pointer flex items-center gap-2"
              >
                <span>↩</span> התנתקות מהמערכת
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
