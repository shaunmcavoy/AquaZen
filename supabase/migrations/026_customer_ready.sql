-- Getting ready for delivery, in the customer's account (Dec 10, 2026, Shaun): once they buy, the customer works
-- through a checklist and takes the access photos we need (parking to the gate, gate, tight corners, anything in
-- the way, where it's going, steps, the electrical panel, the GFCI). Their photos join the same access photos the
-- sales team takes; their notes are kept apart from ours.
alter table customers add column if not exists access_customer_notes text;
alter table customers add column if not exists ready jsonb not null default '{}'::jsonb;
alter table customers add column if not exists access_sent_at timestamptz;
