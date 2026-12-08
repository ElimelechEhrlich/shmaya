-- 0032: the automatic Contreal sync authenticates with a shared secret.
--
-- Since 0031 the contreal-sync Edge Function rejects callers without a staff
-- login. pg_cron now sends the header x-cron-secret, read from Supabase Vault
-- (secret name "contreal_cron_secret") when the job runs — the value is never
-- stored in the job text. The same value must be saved as the Edge Function
-- secret CONTREAL_CRON_SECRET.
--
-- Before running this, create the Vault secret once (it generates a random value):
--   SELECT vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'contreal_cron_secret');
-- and copy it into the function secret:
--   SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'contreal_cron_secret';
--
-- Safe to re-run: the job is (re)created under the same name, same schedule as 0029.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'contreal-sync') THEN
    PERFORM cron.unschedule('contreal-sync');
  END IF;
END $$;

SELECT cron.schedule(
  'contreal-sync',
  '*/5 * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://ixcbkmckwfvzhsspyqxr.supabase.co/functions/v1/contreal-sync',
      body := '{"action": "sync", "source": "cron"}'::jsonb,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'contreal_cron_secret')
      ),
      timeout_milliseconds := 120000
    );
  $job$
);
