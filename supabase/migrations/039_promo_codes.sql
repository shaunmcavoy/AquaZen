-- Public promo codes (Dec 22, 2026, Shaun): the Christmas coupon drop.
-- Shareable codes people screenshot from the post and apply toward a Series Two or Three
-- hot tub, on top of the season of giving back. The amount is in the code name
-- (NOAH-XMAS-<amount>-<letter>). One coupon per order; they expire Dec 27, 2026 at 11:59 pm Pacific.
-- Validated and applied only through the portal function (service role); no public policies.
create table if not exists promo_codes (
  code        text primary key,
  amount_off  integer not null check (amount_off > 0),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
alter table promo_codes enable row level security;

insert into promo_codes (code, amount_off, expires_at) values
  ('NOAH-XMAS-100-A', 100, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-250-A', 250, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-100-B', 100, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-500-A', 500, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-100-C', 100, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-250-B', 250, '2026-12-27 23:59:59-08'),
  ('NOAH-XMAS-500-B', 500, '2026-12-27 23:59:59-08')
on conflict (code) do nothing;
