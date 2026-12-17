alter table public.alerts add column if not exists client_id uuid references public.clients(id) on delete cascade;
alter table public.alerts add column if not exists period text;
alter table public.alerts add column if not exists drivers jsonb not null default '[]'::jsonb;
alter table public.alerts add column if not exists investigation text;
alter table public.alerts add column if not exists acknowledged_at timestamptz;
create unique index if not exists alerts_dedupe_key_unique on public.alerts (dedupe_key) where dedupe_key is not null;
create index if not exists alerts_open_agency_client on public.alerts (agency_id, client_id, acknowledged_at, sent_at, created_at);

