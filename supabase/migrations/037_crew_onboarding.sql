-- Delivery partner onboarding (Dec 15, 2026, Shaun): on a crew's first sign-in they add their company (the name the
-- sales team sees when assigning a crew), a contact name, phone and email, who they want to hear from (the
-- salespeople, or just Shaun) and how (phone or email). Shaun's welcome note comes first.
alter table public.profiles add column if not exists company_name text;
alter table public.profiles add column if not exists contact_name text;
alter table public.profiles add column if not exists contact_phone text;
alter table public.profiles add column if not exists contact_email text;
alter table public.profiles add column if not exists contact_with text check (contact_with in ('sales','shaun'));
alter table public.profiles add column if not exists contact_by text check (contact_by in ('phone','email'));
alter table public.profiles add column if not exists onboarded_at timestamptz;
-- Notes on access photos, a short conversation per photo between the crew and the sales team:
-- { "<photo path>": [ { by, who, crew, text, at } ] }
alter table public.customers add column if not exists access_photo_notes jsonb not null default '{}'::jsonb;
