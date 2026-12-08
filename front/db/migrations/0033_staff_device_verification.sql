-- 0033: אימות מכשיר בקוד במייל ("רק בפעם הראשונה בכל מכשיר").
--
-- כניסה = שם + סיסמה (Supabase Auth) ← נוצר סשן חדש במכשיר. הסשן הזה עדיין
-- לא רואה כלום: public.is_staff() דורש גם שהסשן (session_id שבתוך ה-JWT) יופיע
-- ב-staff_sessions. הפונקציה staff-device שולחת קוד למייל המשרד, ורק אחרי
-- הקלדת הקוד היא מוסיפה את הסשן לטבלה. הסשן נשמר במכשיר (refresh token)
-- ומזהה הסשן לא משתנה ברענון, לכן הקוד לא נדרש שוב באותו מכשיר — עד התנתקות.
--
-- את session_id אי אפשר לזייף: הוא חלק מה-JWT החתום.
-- שתי הטבלאות: service role בלבד (RLS בלי מדיניות, בלי grants לדפדפן).
-- ניתן להריץ שוב.

CREATE TABLE IF NOT EXISTS public.staff_sessions (
  session_id  uuid        PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shmaya_user text        NOT NULL,
  user_agent  text,
  verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_sessions_user_idx ON public.staff_sessions (user_id);

CREATE TABLE IF NOT EXISTS public.staff_device_codes (
  session_id   uuid        PRIMARY KEY,
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash    text        NOT NULL,
  expires_at   timestamptz NOT NULL,
  attempts     int         NOT NULL DEFAULT 0,
  sent_count   int         NOT NULL DEFAULT 1,
  last_sent_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.staff_sessions, public.staff_device_codes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_sessions, public.staff_device_codes TO service_role;
ALTER TABLE public.staff_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_device_codes ENABLE ROW LEVEL SECURITY;

-- עובד = app_metadata.shmaya_user מהרשימה (0031) + סשן שאומת בקוד.
-- SECURITY DEFINER כדי לקרוא את staff_sessions, שהדפדפן לא יכול לקרוא.
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'shmaya_user', '') IN ('מוישי', 'יוחנן', 'שמוליק')
     AND EXISTS (
       SELECT 1 FROM public.staff_sessions s
       WHERE s.session_id::text = coalesce(auth.jwt() ->> 'session_id', '')
         AND s.user_id = auth.uid()
     );
$$;
REVOKE EXECUTE ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated, service_role;

-- המדיניות מ-0031, עם (SELECT is_staff()) — מחושב פעם אחת לשאילתה ולא לכל שורה.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers', 'parent_tasks', 'sub_tasks', 'logs'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS staff_all ON public.%I', t);
    EXECUTE format('CREATE POLICY staff_all ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_staff())) WITH CHECK ((SELECT public.is_staff()))', t);
  END LOOP;

  DROP POLICY IF EXISTS staff_read ON public.contreal_task_link;
  CREATE POLICY staff_read ON public.contreal_task_link FOR SELECT TO authenticated USING ((SELECT public.is_staff()));

  DROP POLICY IF EXISTS staff_customer_files_select ON storage.objects;
  DROP POLICY IF EXISTS staff_customer_files_insert ON storage.objects;
  DROP POLICY IF EXISTS staff_customer_files_update ON storage.objects;
  DROP POLICY IF EXISTS staff_customer_files_delete ON storage.objects;
  CREATE POLICY staff_customer_files_select ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'customer-files' AND (SELECT public.is_staff()));
  CREATE POLICY staff_customer_files_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'customer-files' AND (SELECT public.is_staff()));
  CREATE POLICY staff_customer_files_update ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'customer-files' AND (SELECT public.is_staff()))
    WITH CHECK (bucket_id = 'customer-files' AND (SELECT public.is_staff()));
  CREATE POLICY staff_customer_files_delete ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'customer-files' AND (SELECT public.is_staff()));
END $$;
