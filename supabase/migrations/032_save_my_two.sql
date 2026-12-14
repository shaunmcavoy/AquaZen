-- Save my two (Dec 14, 2026, Shaun): after their two hot tubs, people can save them by email with everything
-- that comes with it, including a free delivery assessment from photos of their spot. The email's link to
-- /assess/?t=<token> lets a lead (no account) add access photos to their own customer record.
alter table public.customers add column if not exists assess_token uuid not null default gen_random_uuid();
create unique index if not exists customers_assess_token_key on public.customers (assess_token);
