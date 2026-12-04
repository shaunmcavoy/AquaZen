-- How far every presentation visitor gets (anonymous browser id), so the evening email can show where people stop.
-- One row per browser per day: furthest chapter (index into the chapter bar), whether they sent Find your Zen and booked a visit.
create table if not exists pres_runs (
  id bigserial primary key,
  day date not null default (now() at time zone 'America/Vancouver')::date,
  vid text not null,
  src text not null default '',
  furthest int not null default 0,
  chapter text not null default '',
  form_sent boolean not null default false,
  booked_visit boolean not null default false,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (vid, day)
);
create index if not exists pres_runs_day on pres_runs (day);
alter table pres_runs enable row level security;

create or replace function track_pres(p_vid text, p_src text, p_furthest int, p_chapter text, p_form boolean default false, p_booked boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Vancouver')::date;
begin
  if p_vid !~ '^[a-z0-9]{8,40}$' or coalesce(p_src,'') !~ '^[a-z0-9-]{0,30}$' or p_chapter !~ '^[a-z0-9-]{0,30}$' then return; end if;
  insert into pres_runs (day, vid, src, furthest, chapter, form_sent, booked_visit)
  values (d, p_vid, coalesce(p_src,''), least(greatest(coalesce(p_furthest,0),0),20), p_chapter, coalesce(p_form,false), coalesce(p_booked,false))
  on conflict (vid, day) do update set
    furthest = greatest(pres_runs.furthest, excluded.furthest),
    chapter = case when excluded.furthest >= pres_runs.furthest then excluded.chapter else pres_runs.chapter end,
    form_sent = pres_runs.form_sent or excluded.form_sent,
    booked_visit = pres_runs.booked_visit or excluded.booked_visit,
    src = case when pres_runs.src = '' then excluded.src else pres_runs.src end,
    last_at = now();
end $$;
revoke all on function track_pres(text, text, int, text, boolean, boolean) from public;
grant execute on function track_pres(text, text, int, text, boolean, boolean) to anon, authenticated;
