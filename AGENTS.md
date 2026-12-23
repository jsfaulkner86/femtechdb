
- Scheduled jobs call edge functions with a one-time `cron_token` from `public.cron_invocation_tokens` (checked via `consume_cron_invocation_token`), never the anon key — the anon key is public, so it cannot prove the caller is the scheduler.
