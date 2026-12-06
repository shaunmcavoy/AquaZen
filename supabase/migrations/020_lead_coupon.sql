-- Dec 6, 2026 (Shaun): people who finish the presentation and send Find your Zen get a personal
-- $500 coupon toward any Series Two or Series Three hot tub (ZEN-NAME-500). One per lead, unique.
alter table leads add column if not exists coupon text;
create unique index if not exists leads_coupon_key on leads (upper(coupon)) where coupon is not null;

-- The code on the sale, so the agreement and quote show "AquaZen coupon (CODE)" as its own bonus row.
-- The $500 itself is part of the extra discount (Zen price minus hot tub value), so the price floor and Noah's limit still apply.
alter table sales add column if not exists coupon text;

-- The coupon on the customer record too (Shaun, Dec 6, 2026), so the back office shows it on the lead
-- and a new sale started from the lead fills it in.
alter table customers add column if not exists coupon text;
update customers c set coupon = l.coupon from leads l where l.coupon is not null and c.coupon is null and ((l.email is not null and lower(c.email) = lower(l.email)) or (l.email is null and l.phone is not null and c.cell = l.phone));
