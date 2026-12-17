alter table public.agencies add column if not exists contact_email text;
alter table public.agencies add column if not exists delivery_method text not null default 'slack';
alter table public.agencies add column if not exists delivery_target text not null default '';
alter table public.agencies add column if not exists logo_url text;
alter table public.agencies add column if not exists report_day integer not null default 4;
alter table public.agencies add column if not exists default_tone text not null default 'direct';
alter table public.agencies add column if not exists sender_name text;
alter table public.agencies add column if not exists sender_email text;
alter table public.agencies drop constraint if exists agencies_report_day_range;
alter table public.agencies add constraint agencies_report_day_range check (report_day between 1 and 28);

create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.admin_sessions enable row level security;
drop policy if exists "service_role_only" on public.admin_sessions;
create policy "service_role_only" on public.admin_sessions for all to service_role using (true) with check (true);
