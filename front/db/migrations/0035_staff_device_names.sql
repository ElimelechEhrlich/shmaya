-- 0035: שם למכשיר. סוג המכשיר שמנוחש מה-User-Agent לא אמין (למשל Chrome בטלפון במצב
-- "אתר למחשב" מדווח "Linux"), ולכן בשלב הקוד העובד נותן שם למכשיר ("הגלקסי של אלימלך"),
-- והמנהל יכול לשנות אותו במסך מכשירים מחוברים. ניתן להריץ שוב.

ALTER TABLE public.staff_sessions ADD COLUMN IF NOT EXISTS device_name text;

-- סוג ההחזרה משתנה (נוסף device_name) — חייבים DROP לפני CREATE
DROP FUNCTION IF EXISTS public.list_staff_devices();
CREATE FUNCTION public.list_staff_devices()
RETURNS TABLE (
  session_id   uuid,
  shmaya_user  text,
  device_name  text,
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
         s.device_name,
         coalesce(nullif(a.user_agent, ''), s.user_agent),
         host(a.ip),
         s.verified_at,
         greatest(a.updated_at, a.refreshed_at AT TIME ZONE 'UTC', s.verified_at)
  FROM public.staff_sessions s
  JOIN auth.sessions a ON a.id = s.session_id AND a.user_id = s.user_id
  ORDER BY 7 DESC;
$$;

REVOKE EXECUTE ON FUNCTION public.list_staff_devices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff_devices() TO service_role;
