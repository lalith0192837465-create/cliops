-- ============ agencies ============
create table agencies (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  ingest_token text unique not null,
  delivery_method text not null default 'slack',   -- 'slack' | 'email'
  delivery_target text not null,
  contact_email text,
  logo_url text,
  brand_color text default '#6366F1',
  status text not null default 'pending',         -- pending|active|paused
  implementation_fee_paid boolean default false,
  implementation_fee_amount integer default 1000,
  report_day integer not null default 4 check (report_day between 1 and 28),
  default_tone text not null default 'direct',
  sender_name text,
  sender_email text,
  created_at timestamptz default now()
);

create table admin_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- ============ clients ============
create table clients (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  display_name text not null,
  slug text not null,
  domain text,
  logo_url text,
  brand_color text,
  industry text,                      -- 'healthcare' | 'ecommerce' | 'b2b' | 'local_service' | 'saas'
  currency text default 'USD',
  timezone text default 'UTC',
  country text,
  report_title text,                  -- 'January Performance Review'
  headline_kpi text,                  -- 'cost_per_appointment' | 'roas' | 'cost_per_lead' | 'auto'
  kpi_targets jsonb default '{}',
  context_notes text,                 -- seasonality, promos, pauses, launches
  tone text default 'direct',         -- formal | warm | direct | blunt
  platforms text[] default '{}',
  slack_channel text,
  recipient_email text,
  cc_email text,
  report_config jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_at timestamptz default now(),
  unique (agency_id, slug)
);

-- ============ client_accounts ============
-- THE FIX: every account row points at a client, so metrics inherit the client with no change.
create table client_accounts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,
  platform text not null,
  external_id text not null,
  account_name text not null,
  client_name text,                   -- our guess, pre-confirmation
  match_confidence numeric,           -- 0..1
  match_reason text,                  -- 'matched on GA4 property name + domain'
  confirmed boolean default false,
  unique (agency_id, platform, external_id)
);

-- ============ daily_metrics ============
-- One row per account per day. client_id lets us query directly by client.
create table daily_metrics (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  platform text not null,
  metric_date date not null,
  spend numeric default 0,
  clicks numeric default 0,
  impressions numeric default 0,
  conversions numeric default 0,      -- PLATFORM-CLAIMED conversions
  conversion_value numeric default 0,
  sessions numeric default 0,         -- GA4-side
  users numeric default 0,
  revenue numeric default 0,
  currency text default 'USD',
  unique (agency_id, client_account_id, metric_date)
);
create index on daily_metrics (agency_id, metric_date);
create index on daily_metrics (client_id, metric_date);

-- ============ campaigns ============
create table campaigns (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  external_id text not null,
  name text,
  status text,
  metric_date date not null,
  spend numeric default 0, clicks numeric default 0, impressions numeric default 0,
  conversions numeric default 0, conversion_value numeric default 0,
  unique (agency_id, external_id, metric_date)
);

-- ============ alerts ============
create table alerts (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  rule_code text not null,
  severity text not null,             -- critical | warning | info
  message text not null,
  created_at timestamptz default now(),
  sent_at timestamptz,
  dedupe_key text unique              -- prevents repeat spam
);

-- ============ reports ============
-- ONE REPORT PER CLIENT PER PERIOD.
create table reports (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,
  period text not null,               -- '2026-11'
  status text not null default 'generating', -- generating|ready|failed
  summary jsonb default '{}'::jsonb,
  html text,
  public_token text unique,
  created_at timestamptz default now(),
  unique (client_id, period)
);

-- ============ settings ============
create table settings (key text primary key, value text);
insert into settings (key,value) values ('report_model','google/gemini-2.0-flash-exp:free');

-- ============ sources ============
-- one row per connected platform
create table sources (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,
  status text not null default 'pending',
  last_sync_at timestamptz,
  detail jsonb default '{}'::jsonb,
  unique (agency_id, platform)
);

alter table public.agencies enable row level security;
create policy "service_role_only" on public.agencies for all to service_role using (true) with check (true);

alter table public.clients enable row level security;
create policy "service_role_only" on public.clients for all to service_role using (true) with check (true);

alter table public.client_accounts enable row level security;
create policy "service_role_only" on public.client_accounts for all to service_role using (true) with check (true);

alter table public.daily_metrics enable row level security;
create policy "service_role_only" on public.daily_metrics for all to service_role using (true) with check (true);

alter table public.campaigns enable row level security;
create policy "service_role_only" on public.campaigns for all to service_role using (true) with check (true);

alter table public.alerts enable row level security;
create policy "service_role_only" on public.alerts for all to service_role using (true) with check (true);

alter table public.reports enable row level security;
create policy "service_role_only" on public.reports for all to service_role using (true) with check (true);

alter table public.settings enable row level security;
create policy "service_role_only" on public.settings for all to service_role using (true) with check (true);

alter table public.sources enable row level security;
create policy "service_role_only" on public.sources for all to service_role using (true) with check (true);


-- ============ ingest_log ============
create table ingest_log (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,
  account_ref text not null,
  row_count integer not null,
  status text not null,
  created_at timestamptz default now()
);
create index on ingest_log (agency_id, created_at);
create index on ingest_log (agency_id, platform);

alter table public.ingest_log enable row level security;
create policy "service_role_only" on public.ingest_log for all to service_role using (true) with check (true);


alter table public.admin_sessions enable row level security;
create policy "service_role_only" on public.admin_sessions for all to service_role using (true) with check (true);
