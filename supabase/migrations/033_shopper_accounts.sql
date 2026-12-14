-- Shopper accounts and the cart (Dec 14, 2026, Shaun: shoppers get a profile too, like Amazon, and the back office
-- keeps shoppers and owners apart for the content we send). A shopper is a customer with an AquaZen login (user_id)
-- and no sale past draft; an owner has bought; a lead has no login yet.
alter table public.customers add column if not exists saved jsonb not null default '{}'::jsonb;   -- answers, picks, looked, builds
alter table public.customers add column if not exists cart jsonb;                                -- the build in their cart
alter table public.customers add column if not exists account_at timestamptz;                    -- when they made their shopper account

create or replace view public.customer_segments with (security_invoker = true) as
select c.id, c.name, c.email, c.cell,
  case when exists (select 1 from public.sales s where s.customer_id = c.id and s.status not in ('draft','cancelled','awaiting_customer')) then 'owner'
       when c.user_id is not null then 'shopper'
       else 'lead' end as segment,
  c.account_at, c.created_at
from public.customers c;
grant select on public.customer_segments to authenticated;
