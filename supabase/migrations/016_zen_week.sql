-- One week after delivery: "How are you enjoying your Zen?" (route zen-week, once per sale).
alter table public.sales add column if not exists zen_week_sent_at timestamptz;

-- Daily at 17:10 UTC (about 9 to 10 am in Vancouver).
select cron.schedule('zen-week', '10 17 * * *', $$
  select net.http_post(
    url := 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/zen-week',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v from public.settings where k = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
