-- Access for the delivery crew (Dec 10, 2026, Shaun): what the sales team learns at the in-home consultation,
-- so the crew knows what they're walking into: notes, labelled photos, wiring and whether a crane is needed.
alter table sales add column if not exists access_notes text;
alter table sales add column if not exists access_wiring text check (access_wiring in ('wired', 'after', 'unknown'));
alter table sales add column if not exists access_crane boolean not null default false;
alter table sales add column if not exists access_photo_paths text[] not null default '{}';
