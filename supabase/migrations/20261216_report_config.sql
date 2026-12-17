alter table public.clients add column if not exists report_config jsonb not null default '{}'::jsonb;
