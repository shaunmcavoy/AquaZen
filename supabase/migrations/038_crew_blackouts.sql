-- Days a delivery crew can't work (Dec 15, 2026, Shaun): every week on certain weekdays (0 = Sunday ... 6 = Saturday)
-- and specific dates. Set by the crew in the delivery calendar; the sales team sees them and is warned when booking.
alter table public.profiles add column if not exists blackout_days smallint[] not null default '{}';
alter table public.profiles add column if not exists blackout_dates date[] not null default '{}';
