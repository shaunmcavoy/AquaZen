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

-- Dec 5, 2026 (Shaun: "keep data on these answers"): each answer is saved as they tap it, anonymously,
-- so we see what people choose even when they don't send the form.
alter table pres_runs add column if not exists fz_answers jsonb not null default '{}'::jsonb;

drop function if exists public.track_fz(text, integer);
create or replace function public.track_fz(p_vid text, p_step integer, p_answers jsonb default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare d date := (now() at time zone 'America/Vancouver')::date; clean jsonb := '{}'::jsonb; k text; v text;
begin
  if p_vid !~ '^[a-z0-9]{8,40}$' then return; end if;
  if jsonb_typeof(p_answers) = 'object' then
    for k, v in select key, value #>> '{}' from jsonb_each(p_answers) loop
      if k in ('people','seat','spot','place','first','longing','power','meet','kind') and v ~ '^[a-z0-9_+-]{1,12}$' then
        clean := clean || jsonb_build_object(k, v);
      end if;
    end loop;
  end if;
  update pres_runs set fz_step = greatest(fz_step, least(greatest(coalesce(p_step,0),0),20)),
         fz_answers = fz_answers || clean, last_at = now()
   where vid = p_vid and day = d;
end $$;

revoke all on function public.track_fz(text, integer, jsonb) from public;
grant execute on function public.track_fz(text, integer, jsonb) to anon, authenticated;
