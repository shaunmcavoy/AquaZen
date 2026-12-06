-- Real stock (Dec 6, 2026, Shaun): units in stock at the AquaSolus distribution centre, shared by every dealer in
-- North America, from the dealer CRM. Shown on Your hot tub exactly as is (never capped or counted down), and used by
-- Noah's "only N left" email to people who registered a coupon while building that model and colour.
create table if not exists public.stock (
  model text not null,
  colour text not null,
  qty int not null check (qty >= 0),
  as_of date not null default ((now() at time zone 'America/Vancouver')::date),
  updated_at timestamptz not null default now(),
  primary key (model, colour)
);
alter table public.stock enable row level security;

create table if not exists public.stock_alerts (
  id bigserial primary key,
  lead_id uuid not null references public.leads(id) on delete cascade,
  model text not null,
  colour text not null,
  qty int not null,
  sent_at timestamptz not null default now(),
  unique (lead_id, model, colour)
);
alter table public.stock_alerts enable row level security;

insert into public.stock (model, colour, qty, as_of) values
  ('Sierra','Odyssey',17,'2026-12-06'),('Sierra','Sterling Silver',12,'2026-12-06'),
  ('Harmony','Odyssey',9,'2026-12-06'),('Harmony','Sterling Silver',2,'2026-12-06'),
  ('Eden','Odyssey',15,'2026-12-06'),('Eden','Sterling Silver',9,'2026-12-06'),
  ('Calma','Odyssey',21,'2026-12-06'),('Calma','Sterling Silver',17,'2026-12-06'),
  ('Aspen','Odyssey',10,'2026-12-06'),('Aspen','Sterling Silver',6,'2026-12-06'),
  ('Cascade','Odyssey',7,'2026-12-06'),('Cascade','Sterling Silver',2,'2026-12-06'),
  ('Serenity','Odyssey',5,'2026-12-06'),('Serenity','Sterling Silver',2,'2026-12-06'),
  ('Solstice','Odyssey',7,'2026-12-06'),('Solstice','Sterling Silver',4,'2026-12-06'),
  ('Zenith','Odyssey',2,'2026-12-06'),('Zenith','Sterling Silver',7,'2026-12-06')
on conflict (model, colour) do update set qty = excluded.qty, as_of = excluded.as_of, updated_at = now();

-- Noah's "only N left" email, once a day at 10:20 am Vancouver time.
select cron.schedule('stock-alerts', '20 18 * * *', $$
  select net.http_post(
    url := 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/stock-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select v from public.settings where k = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
