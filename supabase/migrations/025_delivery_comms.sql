-- Delivery communication, part two (Dec 10, 2026, Shaun):
-- 1 access lives on the customer (a lead can have it before there's a sale; every sale of theirs reads it),
-- 2 the in-home consultation has a day and time, and the customer gets a confirmation,
-- 4 day-before reminders, 5 the crew accepts each job (and each booked day), 6 balance reminders.
alter table customers add column if not exists access_notes text;
alter table customers add column if not exists access_wiring text check (access_wiring in ('wired', 'after', 'unknown'));
alter table customers add column if not exists access_crane boolean not null default false;
alter table customers add column if not exists access_photo_paths text[] not null default '{}';
alter table customers add column if not exists visit_at timestamptz;
alter table customers add column if not exists visit_reminded_for date;

-- Anything already saved on a sale moves to its customer.
update customers c set access_notes = s.access_notes, access_wiring = s.access_wiring, access_crane = s.access_crane, access_photo_paths = s.access_photo_paths
from sales s
where s.customer_id = c.id and c.access_notes is null and coalesce(array_length(c.access_photo_paths, 1), 0) = 0
  and (s.access_notes is not null or s.access_wiring is not null or s.access_crane or coalesce(array_length(s.access_photo_paths, 1), 0) > 0);

alter table sales add column if not exists crew_accepted_at timestamptz;
alter table sales add column if not exists crew_reminded_for date;
alter table sales add column if not exists customer_reminded_for date;
alter table sales add column if not exists balance_reminded_1_at timestamptz;
alter table sales add column if not exists balance_reminded_2_at timestamptz;

-- Hourly; the route only sends after 8 am Vancouver time, once per day per item.
select cron.unschedule('daily-reminders') where exists (select 1 from cron.job where jobname = 'daily-reminders');
select cron.schedule('daily-reminders', '7 * * * *', $$
  select net.http_post(
    url := 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/daily-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v from public.settings where k = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
