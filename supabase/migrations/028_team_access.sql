-- Team access (Dec 10, 2026, Shaun): choose what each person can open and which emails they get, admins included.
-- profiles.menus: NULL = the role's default (admins: everything). Admins can now have rooms taken away too.
-- profiles.notify: which team emails they get, NULL = the role's default. Keys: leads, sales, delivery, service, digest, ads, reviews.
alter table public.profiles add column if not exists notify jsonb;
alter table public.profiles add column if not exists removed_at timestamptz;

create or replace function public.has_menu(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid() and p.active and (
      (p.role = 'admin' and (p.menus is null or k = any(p.menus)))
      or (p.role <> 'admin' and k = any(coalesce(p.menus, case p.role
        when 'staff' then array['customers','sales','new','deliveries','service','resources']
        when 'delivery' then array['deliveries','resources']
        else array[]::text[] end)))
    )
  )
$$;
grant execute on function public.has_menu(text) to authenticated;

-- True costs and profit follow Financials; prices and costs follow Products (or Financials).
drop policy if exists sale_costs_admin on public.sale_costs;
create policy sale_costs_admin on public.sale_costs for all to authenticated
  using (is_admin() and has_menu('money')) with check (is_admin() and has_menu('money'));
drop policy if exists product_costs_admin on public.product_costs;
create policy product_costs_admin on public.product_costs for all to authenticated
  using (is_admin() and (has_menu('products') or has_menu('money'))) with check (is_admin() and has_menu('products'));
drop policy if exists product_lines_admin on public.product_lines;
create policy product_lines_admin on public.product_lines for all to authenticated
  using (is_admin() and (has_menu('products') or has_menu('money'))) with check (is_admin() and has_menu('products'));
drop policy if exists addons_admin on public.addons;
create policy addons_admin on public.addons for all to authenticated
  using (is_admin() and (has_menu('products') or has_menu('money'))) with check (is_admin() and has_menu('products'));

-- Who changed whose access, and when (Team page history).
create table if not exists public.team_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by_id uuid references public.profiles(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  what text not null
);
alter table public.team_log enable row level security;
