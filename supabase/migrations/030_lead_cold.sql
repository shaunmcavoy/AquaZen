-- Unqualified and Cold leads, contact attempts and the Cold drip (Dec 10, 2026, Shaun).
-- Unqualified: not going to buy a hot tub (with a reason). Cold: no reply after 10+ attempts over 7+ days;
-- they get the drip emails (weekly for a month, then monthly) until they reply, buy or unsubscribe.
alter table public.customers
  add column if not exists unqualified_at timestamptz,
  add column if not exists unqualified_reason text,
  add column if not exists cold_at timestamptz,
  add column if not exists last_reply_at timestamptz,
  add column if not exists drip_step int not null default 0,
  add column if not exists drip_next_at timestamptz,
  add column if not exists drip_unsub_at timestamptz,
  add column if not exists drip_token text unique default encode(gen_random_bytes(16), 'hex');
update public.customers set drip_token = encode(gen_random_bytes(16), 'hex') where drip_token is null;

create table if not exists public.customer_contacts (
  id bigserial primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind text not null check (kind in ('call','voicemail','text','email','reply','drip')),
  note text,
  at timestamptz not null default now(),
  by_id uuid references auth.users(id) on delete set null
);
create index if not exists customer_contacts_customer on public.customer_contacts(customer_id, at);
alter table public.customer_contacts enable row level security;
-- Staff see and log contacts for the customers they can see (customers RLS applies inside the subquery).
drop policy if exists contacts_staff_read on public.customer_contacts;
create policy contacts_staff_read on public.customer_contacts for select to authenticated
  using (is_staff() and exists (select 1 from public.customers c where c.id = customer_id));
drop policy if exists contacts_staff_add on public.customer_contacts;
create policy contacts_staff_add on public.customer_contacts for insert to authenticated
  with check (is_staff() and by_id = auth.uid() and kind in ('call','voicemail','text','email','reply')
    and exists (select 1 from public.customers c where c.id = customer_id));
drop policy if exists contacts_staff_del on public.customer_contacts;
create policy contacts_staff_del on public.customer_contacts for delete to authenticated
  using (is_staff() and (by_id = auth.uid() or is_admin()) and kind <> 'drip');
