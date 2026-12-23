SELECT cron.unschedule(jobid) FROM cron.job
WHERE jobname IN ('femtechdb-update-7am-edt', 'femtechdb-update-7am-est', 'femtechdb-update-daily');

SELECT cron.schedule(
  'femtechdb-update-daily',
  '0 12 * * *',
  $job$
    WITH invocation AS (
      INSERT INTO public.cron_invocation_tokens DEFAULT VALUES
      RETURNING token
    )
    SELECT net.http_post(
      url := 'https://hkmmytwlgdxlhadlskiv.supabase.co/functions/v1/update-companies',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('cron_token', invocation.token)
    )
    FROM invocation;
  $job$
);