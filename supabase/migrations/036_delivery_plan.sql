-- Plan the delivery before they buy (Dec 15, 2026, Shaun): a delivery crew can be assigned to a lead (the customer),
-- so the access photos and notes reach the crew and they can send back their delivery plan before the sale.
-- When the customer signs, the sale takes this crew (afterSigned), and the crew gets the job.
alter table public.customers add column if not exists delivery_team_id uuid references public.profiles(id) on delete set null;
alter table public.customers add column if not exists crew_plan text;       -- the crew's plan, in their words
alter table public.customers add column if not exists crew_plan_at timestamptz;
alter table public.customers add column if not exists plan_assigned_at timestamptz;
create index if not exists customers_delivery_team_idx on public.customers (delivery_team_id) where delivery_team_id is not null;
-- The hot tubs the customer is considering, preferred first then option B (slugs). The crew sees only their size and weight.
alter table public.customers add column if not exists plan_tubs text[];
