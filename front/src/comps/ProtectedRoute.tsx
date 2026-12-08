import React, { useEffect, useState } from 'react';
import { authService, staffNameOf } from '../services/authService';
import { supabase } from '../supabaseClient.js';
import { Navigate, useLocation } from 'react-router';

interface ProtectedRouteProps {
    children: React.ReactNode;
}

/**
 * מאפשר כניסה רק עם סשן Supabase של עובד (נשמר במכשיר עד "התנתק").
 * זו שכבת תצוגה בלבד — הנתונים עצמם מוגנים ב-RLS במסד.
 */
export default function ProtectedRoute({ children }: ProtectedRouteProps): React.ReactElement | null {
    const location = useLocation();
    const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');

    useEffect(() => {
        let cancelled = false;
        authService.restoreSession().then(name => {
            if (!cancelled) setState(name ? 'in' : 'out');
        }).catch(() => { if (!cancelled) setState('out'); });

        // סשן שבוטל (התנתקות במכשיר אחר / משתמש שנחסם) — חוזרים למסך הכניסה
        const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
            if (cancelled) return;
            if (event === 'SIGNED_OUT' || (session && !staffNameOf(session.user))) {
                localStorage.removeItem('user_name');
                setState('out');
            }
        });
        return () => { cancelled = true; sub.subscription.unsubscribe(); };
    }, []);

    if (state === 'checking') {
        return (
            <div className="h-screen w-full flex items-center justify-center bg-slate-50">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }
    if (state === 'out') {
        const redirect = encodeURIComponent(location.pathname + location.search);
        return <Navigate to={`/?redirect=${redirect}`} replace />;
    }
    return children as React.ReactElement;
}
