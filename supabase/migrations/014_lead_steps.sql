-- Lead steps between "lead" and "sale", so we can see which ads bring real buyers.
-- qualified_at: a real buyer (a place for it, the budget fits, buying in the next few months).
-- visit_booked_at / visit_held_at: a showroom visit set and kept.
alter table public.customers
  add column if not exists qualified_at timestamptz,
  add column if not exists visit_booked_at timestamptz,
  add column if not exists visit_held_at timestamptz;
