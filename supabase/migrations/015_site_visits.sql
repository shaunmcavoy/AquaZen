-- Visits from tagged links (?from=fbmp-aspen, fbgrp, noah, fbad ...), so the evening email can show
-- which Marketplace listing, group post, Messenger chat or ad sends people to the website,
-- even when they don't fill anything in. One row per browser, source and page per day.
create table if not exists site_visits (
  id bigserial primary key,
  day date not null default (now() at time zone 'America/Vancouver')::date,
  vid text not null,
  src text not null,
  page text not null,
  seconds int not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (vid, src, page, day)
);
create index if not exists site_visits_day on site_visits (day);
alter table site_visits enable row level security;

create or replace function track_visit(p_vid text, p_src text, p_page text, p_seconds int default 0)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Vancouver')::date;
begin
  if p_vid !~ '^[a-z0-9]{8,40}$' or p_src !~ '^[a-z0-9-]{2,30}$' or length(p_page) > 100 or p_page !~ '^/' then return; end if;
  if (select count(*) from site_visits where vid = p_vid and day = d) >= 40 then return; end if;
  insert into site_visits (day, vid, src, page, seconds)
  values (d, p_vid, p_src, p_page, least(greatest(coalesce(p_seconds, 0), 0), 7200))
  on conflict (vid, src, page, day) do update
    set seconds = greatest(site_visits.seconds, excluded.seconds), last_at = now();
end $$;
revoke all on function track_visit(text, text, text, int) from public;
grant execute on function track_visit(text, text, text, int) to anon, authenticated;
