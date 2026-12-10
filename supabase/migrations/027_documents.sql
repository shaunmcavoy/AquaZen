-- Documents room uploads (Dec 10, 2026, Shaun): admins add PDFs and choose who sees them.
create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  note text,
  path text not null,
  size bigint,
  audience text not null default 'all' check (audience in ('all', 'sales', 'crew')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
alter table documents enable row level security;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;
