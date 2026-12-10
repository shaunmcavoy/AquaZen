-- Staff invites that never expire (Dec 10, 2026, Shaun): the welcome email's button opens
-- /login/?invite=<token>, they create their password there once, and the token is used up.
create table if not exists public.staff_invites (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique,
  sent_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.staff_invites enable row level security; -- no policies: server only

alter table public.profiles add column if not exists password_set_at timestamptz;
update public.profiles p set password_set_at = u.last_sign_in_at
  from auth.users u where u.id = p.id and p.password_set_at is null and u.last_sign_in_at is not null;
