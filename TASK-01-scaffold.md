# TASK-01 — Scaffold, Database, Auth

**Paste everything between the markers into mindshub cowork.**

=== PASTE INTO MINDSHUB COWORK ===

Context: we are building "Automated Client Reporting & Executive Ops Desk" — a service for small marketing agencies. Agencies connect their clients' ad accounts via Make.com; we produce one branded executive report per client, per month, delivered as a link. Pricing: $1,000 one-time implementation + $800/month up to 50 clients + $15 per extra client.

TASK: Create the project scaffold and the database. This block is self-contained — everything you need is below. Do not ask for files.

Build:
1. Next.js 15 (App Router) + TypeScript + Tailwind. Repo root is the GitHub repo the user already created. Use `npm`.
2. Folder structure:
   - `app/api/...` — route handlers
   - `lib/` — math.ts, report.tsx, model.ts, alerts.ts, delivery.ts, ingest.ts, mapping.ts, detect.ts (NO platform SDK clients — V1 data arrives via Make.com HTTP POST)
   - `make/` — the Make.com scenario guides (filled in by TASK-03)
   - `supabase/schema.sql` — the full schema
   - `components/` — React components
3. `supabase/schema.sql` — use EXACTLY the SQL below. Do not redesign, rename, or drop anything.

```sql
-- ============ agencies ============
create table agencies (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  ingest_token text unique not null,
  delivery_method text not null default 'slack',   -- 'slack' | 'email'
  delivery_target text not null,
  brand_color text default '#6366F1',
  status text not null default 'pending',         -- pending|active|paused
  implementation_fee_paid boolean default false,
  implementation_fee_amount integer default 1000,
  created_at timestamptz default now()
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
```

After creating the tables: **enable Row Level Security on every table** (with service-role-only policies for now — no public roles).

4. `.env.example` with these keys and empty values: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `ADMIN_SECRET`, `OPENROUTER_API_KEY`, `REPORT_MODEL`, `NEXT_PUBLIC_APP_URL`, `SLACK_WEBHOOK_URL`, `RESEND_API_KEY`. (No Google API credentials of any kind — V1 gets data from Make.com.)
5. `lib/supabase.ts` — server-side only Supabase client using the service role key. Never import this into a client component.
6. `lib/auth.ts` — a helper `requireAdmin(request)` that checks a shared admin secret header (`x-admin-secret` compared against `ADMIN_SECRET` env var) and returns 401 if absent. Keep it simple. Do not build a full user system.
7. `app/api/health/route.ts` — returns `{ ok: true, ts: <iso> }`.
8. `app/api/onboard/route.ts` — POST. Body: `{ agencyName, deliveryMethod, deliveryTarget, brandColor }`. Creates an agency row with a slug (slugify the name, append a short random suffix if taken), a random `ingest_token` (32+ chars), status 'pending'. Returns `{ agencyId, slug, ingestToken }`.
9. `app/api/status/[agencyId]/route.ts` — GET. Returns `{ agency, sources: [], clients: [], accounts: [] }` from the database. Require the admin secret.
10. `lib/ingest.ts` — a shared helper `authenticateIngest(request)` that reads the `Authorization: Bearer <token>` header, looks up the agency by `ingest_token`, and returns the agency or null.

Constraints:
- TypeScript strict mode. No `any` in exported function signatures.
- Money is $0. No paid dependencies. Only: `next`, `react`, `react-dom`, `@supabase/supabase-js`, `zod`, `date-fns`, `tailwindcss`, `clsx`. Add more only if essential.
- Do not create a PDF export. Do not create a dashboard.
- Do not build any ingest endpoints yet — that is TASK-03 (Make.com only). Just leave the routes out.

When done, print:
- The list of files you created
- Anything you had to decide that the spec left open

=== END PASTE ===

---

## Definition of Done

- [ ] `npm run dev` starts with no errors
- [ ] `GET /api/health` returns `{"ok":true,...}`
- [ ] `POST /api/onboard` creates an agency and returns an id + ingest token
- [ ] `GET /api/status/<id>` returns JSON with the agency object
- [ ] `supabase/schema.sql` matches the SQL above exactly (9 tables)
- [ ] RLS enabled on every table
- [ ] No `.env` values hardcoded anywhere
- [ ] `npm run build` succeeds
