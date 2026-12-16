-- No-password profiles (Dec 15, 2026, Shaun): shoppers save their profile with first name, email and phone only.
-- profile_token is their personal "Back to my hot tub" link (/your-hot-tub/?p=<token>), which never expires and signs
-- them in on any device while they're shopping. Owners (a sale past draft) sign in with a password instead.
-- login_link_at: when we last emailed someone their link (so it can't be used to flood an inbox).
alter table public.customers add column if not exists profile_token uuid not null default gen_random_uuid();
create unique index if not exists customers_profile_token_key on public.customers (profile_token);
alter table public.customers add column if not exists login_link_at timestamptz;
