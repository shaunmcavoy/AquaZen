-- How far people get inside Find your Zen at the end of the presentation (Dec 5, 2026).
-- fz_step: 0 = never opened, 1 = tapped "Find mine" (sees screen 1), 2 = reached screen 2, ... (the contact screen is the last).
alter table pres_runs add column if not exists fz_step int not null default 0;

create or replace function public.track_fz(p_vid text, p_step integer)
returns void language plpgsql security definer set search_path to 'public' as $$
declare d date := (now() at time zone 'America/Vancouver')::date;
begin
  if p_vid !~ '^[a-z0-9]{8,40}$' then return; end if;
  update pres_runs set fz_step = greatest(fz_step, least(greatest(coalesce(p_step,0),0),20)), last_at = now()
   where vid = p_vid and day = d;
end $$;

revoke all on function public.track_fz(text, integer) from public;
grant execute on function public.track_fz(text, integer) to anon, authenticated;
