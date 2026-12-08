import { supabase } from '../supabaseClient.js';

export const ALLOWED_USERS: string[] = ["מוישי", "יוחנן", "שמוליק"];

// רואים את כל משימות קונטריל, מקובצות לפי עובד. שאר המשתמשים רואים רק את המשויכות אליהם.
export const CONTREAL_MANAGERS: string[] = ["מוישי"];

/**
 * כניסה אמיתית דרך Supabase Auth: לכל עובד משתמש עם סיסמה אישית.
 * העובד בוחר שם מהרשימה ומקליד סיסמה — כתובת המייל פנימית ולא מוצגת לו.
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

export type LoginResult = { ok: true } | { ok: false; error: 'unknown_user' | 'bad_credentials' | 'not_staff' | 'network' };

export interface AuthService {
  login(username: string | null | undefined, password: string): Promise<LoginResult>;
  /** בודק את הסשן השמור (המכשיר זוכר את העובד) ומסנכרן את השם המקומי. */
  restoreSession(): Promise<string | null>;
  isAuthenticated(): boolean;
  logout(): Promise<void>;
  getCurrentUser(): string | null;
  canDelete(): boolean;
  canEditRestricted(restrictedTo: string | null | undefined): boolean;
  canManageWaitingStatus(): boolean;
  isContrealManager(): boolean;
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
      await supabase.auth.signOut();
      localStorage.removeItem(USER_NAME_KEY);
      return { ok: false, error: 'not_staff' };
    }
    localStorage.setItem(USER_NAME_KEY, cleanUsername);
    return { ok: true };
  },

  async restoreSession(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    const name = staffNameOf(data.session?.user);
    if (name) localStorage.setItem(USER_NAME_KEY, name);
    else localStorage.removeItem(USER_NAME_KEY);
    return name;
  },

  // שם מקומי קיים רק אחרי כניסה מוצלחת / סשן שאומת ב-restoreSession.
  // זו רק תצוגה — הגישה לנתונים נאכפת ב-Supabase (RLS), לא כאן.
  isAuthenticated(): boolean {
    return !!this.getCurrentUser();
  },

  async logout(): Promise<void> {
    localStorage.removeItem(USER_NAME_KEY);
    localStorage.removeItem('is_authenticated'); // שארית מהכניסה הישנה
    await supabase.auth.signOut().catch(() => {});
  },

  getCurrentUser(): string | null {
    const name = localStorage.getItem(USER_NAME_KEY);
    return name && ALLOWED_USERS.includes(name) ? name : null;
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
