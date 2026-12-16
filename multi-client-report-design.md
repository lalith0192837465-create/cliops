# REPORTS — How 37 Clients Get 37 Different Reports
**The answer: one engine, one template, N data fills. The differentiation lives in a `clients` table that the spec was missing.**

---

## 1. The missing concept

The current schema has **agency → account**. That is wrong. It would produce one report per agency per month, listing all their clients.

The real world has **three layers:**

```
AGENCY   Acme Digital          ← our customer. Pays us $800/mo.
  └── CLIENT   Brightsmile Dental   ← the agency's customer. Gets a report.
        └── ACCOUNT   Google Ads 123-456-7890
        └── ACCOUNT   GA4 property 345678901
        └── ACCOUNT   Meta ad acct 55667788
```

**One agency. Many clients. Each client has many platform accounts.**

The agency's ad account named "Brightsmile - Search" and the GA4 property named "Brightsmile" are **the same client**. The report is per **client**, not per account.

That is the whole fix. Add a `clients` table between `agencies` and `client_accounts`, and one report per client per period.

---

## 2. Worked example — one agency, three clients, one engine

Acme Digital. Three retainers. One template. Three completely different reports.

| | **Brightsmile Dental** | **Lumen Coffee Co** | **Northgate Fitness** |
|---|---|---|---|
| Industry | Healthcare / local service | E-commerce / DTC | B2B lead gen |
| Google Ads | 123-456-7890 | 222-333-444 | 333-444-555 |
| GA4 | 345678901 | 456789012 | 567890123 |
| Meta | 55667788 | — | 678901234 |
| Currency | USD | USD | USD |
| Reporting day | 1st | 1st | 1st |
| **Headline KPI** | **Cost per booked appointment** | **ROAS** | **Cost per qualified lead** |
| Secondary KPI | Cost per lead | New customer rate | MQL → SQL rate |
| Benchmark target | CPL < $45 | ROAS ≥ 4.0x | CPL < $180 |
| Seasonality note | "Q1 is peak new-patient season" | "Black Friday is 11% of annual revenue" | "Budget is paused Dec–Jan" |
| Tone | Formal, clinical | Warm, brand-led | Blunt, numbers-first |
| Report title | "January Performance Review" | "January Growth Report" | "January Pipeline Report" |
| Channels shown | Google Ads, Meta | Google Ads, GA4 | Google Ads, Meta, GA4 |
| Client domain | brightsmiledental.com | lumencoffee.co | northgatefit.com |

**Same code path. Same template. Same renderer.** Different rows.

---

## 3. What actually varies (the differentiation matrix)

| Layer | Set by | When |
|---|---|---|
| **Agency-level** (shared) | Agency | Onboarding |
| Agency name, logo, brand colour | Agency | Onboarding |
| Report sender name, sender email | Agency | Onboarding |
| Slack channel / delivery target | Agency | Onboarding |
| Agency contact + "Prepared by" footer | Agency | Onboarding |
| Reporting day of month | Agency | Onboarding |
| Default tone | Agency | Onboarding |
| **Client-level** (per report) | | |
| Client display name | Agency confirms | Mapping table |
| Client logo | Auto from domain | Setup |
| Client domain | Auto from GA4 property | Setup |
| Client industry / business type | Auto-detect, agency confirms | Setup |
| Currency | Auto from ad account | Setup |
| Timezone | Auto from GA4 property | Setup |
| **Headline KPI + secondary KPI** | Auto by industry, agency can override | Setup |
| Benchmark targets | Agency input (optional) | Setup |
| Seasonality / context notes | Agency input (optional) | Setup |
| Tone override | Agency input (optional) | Setup |
| Report title template | Auto by industry | Setup |
| Channels to display | Auto from connected accounts | Setup |
| Slack channel per client (optional) | Agency input | Setup |

**Key insight:** almost all of this is **auto-detected**. The agency only overrides what a machine cannot know (targets, seasonality, tone). This is why onboarding stays at ~7 minutes for 37 clients.

---

## 4. Corrected schema

```sql
create table clients (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,

  -- identity
  display_name text not null,          -- 'Brightsmile Dental'
  slug text not null,
  domain text,                        -- brightsmiledental.com
  logo_url text,
  brand_color text,                   -- client's own brand colour (optional)

  -- context (auto-detected, agency-overridable)
  industry text,                      -- 'healthcare' | 'ecommerce' | 'b2b' | 'local_service' | 'saas'
  currency text default 'USD',
  timezone text default 'UTC',
  country text,

  -- how this client's report reads
  report_title text,                  -- 'January Performance Review'
  headline_kpi text,                  -- 'cost_per_appointment' | 'roas' | 'cost_per_lead' | 'auto'
  kpi_targets jsonb default '{}',      -- {"cpl": 45, "roas": 4.0}
  context_notes text,                 -- seasonality, promos, pauses, launches
  tone text default 'direct',          -- formal | warm | direct | blunt
  platforms text[] default '{}',      -- which channels this report shows
  slack_channel text,                 -- optional per-client channel

  -- delivery
  recipient_email text,               -- optional: report goes to the CLIENT, not just the agency
  cc_email text,

  status text not null default 'active',
  created_at timestamptz default now(),
  unique (agency_id, slug)
);

create table client_accounts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,   -- <-- THE FIX
  platform text not null,
  external_id text not null,
  account_name text not null,
  client_name text,                   -- our guess, pre-confirmation
  match_confidence numeric,           -- 0..1, how sure we are of the mapping
  match_reason text,                  -- 'matched on GA4 property name + domain'
  confirmed boolean default false,
  unique (agency_id, platform, external_id)
);
```

And `reports` moves from `(agency_id, period)` to **`(client_id, period)`**:

```sql
create table reports (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  client_id uuid references clients(id) on delete cascade,   -- <-- ONE REPORT PER CLIENT
  period text not null,                -- '2026-11'
  status text not null default 'generating',
  summary jsonb default '{}',
  html text,
  public_token text unique,
  created_at timestamptz default now(),
  unique (client_id, period)
);
```

`daily_metrics`, `campaigns`, and `alerts` already key off `client_account_id`, so they inherit the client correctly with no change.

---

## 5. The renderer

One function. One template. It is data-driven, not code-driven.

```
renderReport(agency, client, period) -> html
```

Steps:
1. Pull `daily_metrics` + `campaigns` for every `client_accounts` row where `client_id = client.id`.
2. Run the deterministic math → the universal core (spend, impressions, clicks, platform-claimed conversions, GA4-recorded conversions, **reconciliation gap**, CAC, trend vs prior period).
3. Pick the headline KPI from `client.headline_kpi` (or auto from `client.industry`). The **math layer knows how to compute every KPI**; the choice is data.
4. Build the narrative with the model, using `client.tone`, `client.context_notes`, `client.kpi_targets`, and the computed numbers. Same model, same prompt template — **different inputs produce different reports.** The model never decides what the numbers are; it only writes about them.
5. Render the HTML with `agency.brand_color` + `agency.logo`, `client.display_name`, `client.logo_url`, `client.currency`, the client's own period label.
6. Deliver to `client.slack_channel` if set, else the agency channel. CC `client.recipient_email` if set.

**The template never changes between clients. Nothing is hardcoded per client. That is the whole design.**

---

## 6. How we know which account belongs to which client

This is the mapping problem from `01-DECISIONS/onboarding-watch-mode.md` Stage 2, now with the scoring detail.

**Signals, strongest first:**

| Signal | Confidence | Example |
|---|---|---|
| GA4 property domain matches a known client domain | 0.95 | `brightsmiledental.com` → Brightsmile |
| Account name contains a client name from the roster | 0.90 | `Brightsmile - Search` |
| GA4 property name matches account name | 0.85 | both say "Brightsmile" |
| CSV filename / export label | 0.70 | `brightsmile_ads_dec.csv` |
| MCC tree position (client accounts under a named parent) | 0.65 | parent account "Brightsmile" |
| Campaign names repeat the client name | 0.55 | `Brightsmile - Nonbrand` |

**How the roster arrives (one paste):**
The agency pastes their client list once — from a spreadsheet column, a CSV, or a Notion table. One paste. We fuzzy-match it against every discovered account. Every account lands on a proposed client with a confidence bar. The agency confirms or corrects, in one table, once.

**Unmatched accounts** are not left to rot. They appear as "⚠ 3 accounts unmatched" and the agency assigns them. Once assigned, we **remember that mapping forever** (`client_accounts.confirmed = true`) and apply it automatically every month with no further input.

**That is the compounding:** month 2 needs zero mapping work. Month 3 needs zero. The agency's setup tax is a one-time 2 minutes.

---

## 7. Industry → KPI mapping (auto)

| `industry` | Headline KPI | Secondary | Report title |
|---|---|---|---|
| `ecommerce` | ROAS | New customer rate, AOV | "Growth Report" |
| `b2b` | Cost per qualified lead | MQL→SQL rate, pipeline | "Pipeline Report" |
| `local_service` | Cost per booked appointment | Cost per lead, call volume | "Performance Review" |
| `healthcare` | Cost per booked appointment | Cost per lead, new patients | "Performance Review" |
| `saas` | CAC | LTV:CAC, net revenue retention | "Performance Review" |
| `leadgen` | Cost per lead | Lead-to-opportunity rate | "Performance Review" |

The agency can override per client. **This is what makes each report genuinely different, not just a name swap** — a dental clinic's report is about appointment cost; a DTC brand's is about ROAS; a B2B agency's is about pipeline. The same code produces both because the KPI is data.

---

## 8. Two report types (both matter)

| Report | Audience | Frequency | Purpose |
|---|---|---|---|
| **Client report** | The agency's client | Monthly (agency's chosen day) | The deliverable. Branded PDF + link + summary in Slack/email. |
| **Agency roll-up** | The agency owner | Monthly + weekly digest | "All 37 clients: 4 need attention." This is what the owner shows their boss. **This is what justifies $800.** |

The roll-up is cheap to build (same data, one more aggregation) and it is the report that makes renewal automatic. **Do not cut it.** Put it on Day 12 of the build.

---

## 9. What this changes in the build

| Change | Where | Cost |
|---|---|---|
| Add `clients` table + `client_id` on `client_accounts` and `reports` | Schema | 30 min |
| Build the mapping table UI (one table, dropdowns, confidence bars) | Frontend | 1 day |
| Auto-detect: domain, industry, currency, timezone, logo, brand colour | Backend | 1 day |
| Industry → KPI table + KPI selection in the renderer | Backend | 0.5 day |
| Agency roll-up page | Frontend + backend | 0.5 day |
| **Total** | | **~3.5 days** |

**Day 9–12 of the Dec 9–25 window already has slack.** The mapping table replaces the old "report view" screen, which we were going to build anyway. Net new cost is ~2 days.

---

## 10. The rule that keeps this from becoming 37 custom builds

> **If it is not a row in a table, it is not a feature.**

Every per-client difference must be a **column**, never an `if (client === 'Brightsmile')` branch in code. The moment you write a client-specific branch, you have 37 custom reports, and you are an agency, not a product.

The only per-client logic allowed is **data-driven selection** (which KPI, which channels, which tone) and **the deterministic math**, which must support every KPI for every client from day one.
