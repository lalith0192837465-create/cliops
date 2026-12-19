alter table public.agencies
  add column if not exists report_delivery_pref text not null default 'client';

alter table public.agencies
  drop constraint if exists agencies_report_delivery_pref_check;

alter table public.agencies
  add constraint agencies_report_delivery_pref_check
  check (report_delivery_pref in ('client', 'agency'));
