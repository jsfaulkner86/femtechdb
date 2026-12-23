SELECT cron.unschedule('femtechdb-fetch-logos-edt');
SELECT cron.unschedule('femtechdb-fetch-logos-est');
SELECT cron.unschedule('femtechdb-enrich-sources-edt');
SELECT cron.unschedule('femtechdb-enrich-sources-est');

SELECT cron.schedule(
  'femtechdb-fetch-logos-daily',
  '5 12 * * *',
  $command$
    WITH invocation AS (
      INSERT INTO public.cron_invocation_tokens DEFAULT VALUES
      RETURNING token
    )
    SELECT net.http_post(
      url := 'https://hkmmytwlgdxlhadlskiv.supabase.co/functions/v1/fetch-logos',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('batchSize', 100, 'cron_token', invocation.token)
    )
    FROM invocation;
  $command$
);

SELECT cron.schedule(
  'femtechdb-enrich-sources-daily',
  '10 12 * * *',
  $command$
    WITH invocation AS (
      INSERT INTO public.cron_invocation_tokens DEFAULT VALUES
      RETURNING token
    )
    SELECT net.http_post(
      url := 'https://hkmmytwlgdxlhadlskiv.supabase.co/functions/v1/enrich-sources',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('batchSize', 30, 'cron_token', invocation.token)
    )
    FROM invocation;
  $command$
);