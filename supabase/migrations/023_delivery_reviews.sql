-- Delivery teams and customer reviews (Dec 9, 2026, Shaun).
-- A delivery team is a delivery-role login (one account per crew). The sales team assigns a crew to a sale and can
-- change it. Ten minutes after the crew marks it delivered, the customer gets a thank-you email asking them to rate the
-- crew's professionalism, attitude and competency (1 to 5) with notes. The rating belongs to that crew; they see their
-- ratings, and their customer's notes only when an admin chooses to share them. Shaun and Tovi get every rating by email.

alter table public.sales add column if not exists delivery_team_id uuid references public.profiles(id) on delete set null;

create table if not exists public.delivery_reviews (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null unique references public.sales(id) on delete cascade,
  team_id uuid references public.profiles(id) on delete set null,
  token text not null unique default replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  send_after timestamptz not null default now() + interval '10 minutes',
  emailed_at timestamptz,
  professionalism smallint check (professionalism between 1 and 5),
  attitude smallint check (attitude between 1 and 5),
  competency smallint check (competency between 1 and 5),
  notes text,
  submitted_at timestamptz,
  share_notes boolean not null default false,
  shared_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists delivery_reviews_team on public.delivery_reviews(team_id);
alter table public.delivery_reviews enable row level security;
-- No policies: only the portal function (service role) reads and writes reviews.

insert into public.settings (k, v) values ('review_report_to', 'shaun@aquazen.ca, tovi@aquazen.ca') on conflict (k) do nothing;

select cron.unschedule('review-requests') where exists (select 1 from cron.job where jobname = 'review-requests');
select cron.schedule('review-requests', '*/2 * * * *', $$
  select net.http_post(
    url := 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/review-requests',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v from public.settings where k = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
