-- Dec 5, 2026 (Shaun): Find your Zen on the presentation only requires a phone number OR an email.
alter table leads alter column email drop not null;

-- Same day: the presentation's Find your Zen now asks size too, so track_fz accepts it.
create or replace function public.track_fz(p_vid text, p_step integer, p_answers jsonb default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare d date := (now() at time zone 'America/Vancouver')::date; clean jsonb := '{}'::jsonb; k text; v text;
begin
  if p_vid !~ '^[a-z0-9]{8,40}$' then return; end if;
  if jsonb_typeof(p_answers) = 'object' then
    for k, v in select key, value #>> '{}' from jsonb_each(p_answers) loop
      if k in ('people','size','seat','spot','place','first','longing','power','meet','kind') and v ~ '^[a-z0-9_+-]{1,12}$' then
        clean := clean || jsonb_build_object(k, v);
      end if;
    end loop;
  end if;
  update pres_runs set fz_step = greatest(fz_step, least(greatest(coalesce(p_step,0),0),20)),
         fz_answers = fz_answers || clean, last_at = now()
   where vid = p_vid and day = d;
end $$;
