-- 0031: data is reachable only by logged-in staff (Supabase Auth), never by the anon key.
--
-- Until now the browser used the anon key directly and login was a name picker
-- with no password, so anyone holding the key (it ships in the site's JS) could
-- read, change and delete every customer, task, log and customer file.
--
-- After this migration:
--   * anon (the public key) has no access to anything in "public" and no access
--     to the customer-files bucket. The key that leaked becomes useless.
--   * authenticated users get access ONLY if an admin set
--     app_metadata.shmaya_user to one of the staff names (public.is_staff()).
--     app_metadata can be set only with the service role (dashboard / SQL),
--     never by the user, so a self-made account gets nothing.
--   * service_role (Edge Functions, dashboard) is unchanged.
--
-- Existing policies on the app tables and on customer-files objects were written
-- for the anon key; they are dropped (each one is printed as a NOTICE) and
-- replaced with the staff policies below.
--
-- Safe to re-run. Run it right after the staff users are created (see the
-- rollout steps in CLAUDE.md, "Login and data access").

-- ── who is staff ──
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'shmaya_user') IN ('מוישי', 'יוחנן', 'שמוליק'), false)
$$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_staff() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated, service_role;

DO $$
DECLARE
  r record;
  t text;
BEGIN
  -- 1. Nothing in "public" for anon or authenticated by default.
  FOR r IN
    SELECT c.oid::regclass AS rel, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  LOOP
    EXECUTE format('REVOKE ALL ON %s FROM anon, authenticated', r.rel);
    IF r.relname NOT IN ('customers', 'parent_tasks', 'sub_tasks', 'logs',
                         'contreal_auth', 'contreal_task_link', 'contreal_user_map') THEN
      RAISE NOTICE 'other relation in public (now closed to the site): %', r.relname;
    END IF;
  END LOOP;

  -- 2. App tables: full access for staff only.
  FOREACH t IN ARRAY ARRAY['customers', 'parent_tasks', 'sub_tasks', 'logs'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'table % not found, skipped', t;
      CONTINUE;
    END IF;
    FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      RAISE NOTICE 'dropping policy "%" on %', r.policyname, t;
      EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY staff_all ON public.%I FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff())', t);
  END LOOP;

  -- 3. Contreal link: staff may read; only the Edge Function (service role) writes.
  IF to_regclass('public.contreal_task_link') IS NOT NULL THEN
    FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contreal_task_link' LOOP
      RAISE NOTICE 'dropping policy "%" on contreal_task_link', r.policyname;
      EXECUTE format('DROP POLICY %I ON public.contreal_task_link', r.policyname);
    END LOOP;
    ALTER TABLE public.contreal_task_link ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.contreal_task_link TO authenticated;
    CREATE POLICY staff_read ON public.contreal_task_link FOR SELECT TO authenticated USING (public.is_staff());
  END IF;

  -- 4. Contreal tokens / user mapping: server only (no grants, RLS on, no policies).
  FOREACH t IN ARRAY ARRAY['contreal_auth', 'contreal_user_map'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;

  -- 5. Customer files (private bucket "customer-files"): staff only.
  IF to_regclass('storage.objects') IS NOT NULL THEN
    FOR r IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND (coalesce(qual, '') || ' ' || coalesce(with_check, '')) LIKE '%customer-files%'
    LOOP
      RAISE NOTICE 'dropping storage policy "%"', r.policyname;
      EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
    END LOOP;
    -- A policy for anon/public that names no bucket would still open customer-files.
    -- Drop those too when customer-files is the only bucket; otherwise just report them.
    FOR r IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND (roles && ARRAY['anon', 'public']::name[])
    LOOP
      IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id <> 'customer-files') THEN
        RAISE NOTICE 'dropping storage policy "%" (open to anon/public)', r.policyname;
        EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
      ELSE
        RAISE WARNING 'storage policy "%" is open to anon/public and other buckets exist — review it', r.policyname;
      END IF;
    END LOOP;
    CREATE POLICY staff_customer_files_select ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'customer-files' AND public.is_staff());
    CREATE POLICY staff_customer_files_insert ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'customer-files' AND public.is_staff());
    CREATE POLICY staff_customer_files_update ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'customer-files' AND public.is_staff())
      WITH CHECK (bucket_id = 'customer-files' AND public.is_staff());
    CREATE POLICY staff_customer_files_delete ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'customer-files' AND public.is_staff());
  END IF;
END $$;
