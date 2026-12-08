-- 0034: ניהול מכשירים מחוברים — המנהל רואה את כל המכשירים שאומתו בקוד (0033) ויכול לנתק כל אחד.
--
-- שתי הפונקציות service role בלבד: נקראות מהפונקציה staff-device, שבודקת שהמבקש מנהל.
-- ניתוק = מחיקת הסשן ב-auth.sessions (ה-refresh token מתבטל, המכשיר לא יתחבר שוב בלי
-- שם + סיסמה + קוד) ומחיקת השורה ב-staff_sessions (is_staff() נכשל מיד, גם לפני שפג
-- ה-access token). ניתן להריץ שוב.

CREATE OR REPLACE FUNCTION public.list_staff_devices()
RETURNS TABLE (
  session_id   uuid,
  shmaya_user  text,
  user_agent   text,
  ip           text,
  verified_at  timestamptz,
  last_active  timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.session_id,
         s.shmaya_user,
         coalesce(nullif(a.user_agent, ''), s.user_agent),
         host(a.ip),
         s.verified_at,
         greatest(a.updated_at, a.refreshed_at AT TIME ZONE 'UTC', s.verified_at)
  FROM public.staff_sessions s
  JOIN auth.sessions a ON a.id = s.session_id AND a.user_id = s.user_id
  ORDER BY 6 DESC;
$$;

CREATE OR REPLACE FUNCTION public.revoke_staff_device(target uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE trusted_removed boolean;
BEGIN
  DELETE FROM public.staff_sessions WHERE session_id = target;
  trusted_removed := FOUND;
  DELETE FROM auth.sessions WHERE id = target;
  RETURN trusted_removed OR FOUND;
END;
$$;

-- ניקוי: מכשירים שהתנתקו (הסשן כבר לא קיים) לא נשארים ברשימת המאומתים
CREATE OR REPLACE FUNCTION public.cleanup_staff_sessions()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH d AS (
    DELETE FROM public.staff_sessions s
    WHERE NOT EXISTS (SELECT 1 FROM auth.sessions a WHERE a.id = s.session_id)
    RETURNING 1
  )
  SELECT count(*)::int FROM d;
$$;

REVOKE EXECUTE ON FUNCTION public.list_staff_devices(), public.revoke_staff_device(uuid), public.cleanup_staff_sessions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff_devices(), public.revoke_staff_device(uuid), public.cleanup_staff_sessions() TO service_role;
