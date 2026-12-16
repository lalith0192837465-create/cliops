# BACKEND SPEC — Client Reporting & Executive Ops Desk
**Target:** 2 paying agencies by March 2027 · **Budget:** $0 until Client #1 pays
**Launch scope:** Google Ads (MCC script) + GA4 (service account) + Google Search Console + universal CSV intake. **Meta API deferred** to Phase 4.5 (CSV intake covers Meta on day 1).
**Stack:** Next.js (App Router) on Vercel · Supabase (Postgres + Auth) · Google Cloud service account · OpenRouter (1-line model swap)

> **READ `02-BUILD/specs/platforms.md` FIRST.** It defines the platform-agnostic schema that supersedes §3.2 below, the connector contract, the CSV intake route, the AI Discovery line item, and the multi-platform math + alert rules. §3.2 in this file is retained only as a simpler single-platform starting point — **`02-BUILD/specs/platforms.md` §4 wins.**
> **READ `01-DECISIONS/multi-client-report-design.md` — THIS OVERRIDES THE SCHEMA IN §3.2.** The schema below has **two layers (agency → account) and is missing the `clients` table.** The real hierarchy is **agency → client → account**, and reports are per **client**, not per agency. `01-DECISIONS/multi-client-report-design.md` §4 has the corrected SQL. Use that, not §3.2.
> **READ `02-BUILD/specs/onboarding-access.md` NEXT.** It defines the three setup modes (Self-Serve / White Glove / CSV), the white-glove onboarding flow, the access guardrails, and the Google Ads developer-token sunset. The onboarding wizard in §3.4 must implement these modes.
> **READ `01-DECISIONS/onboarding-watch-mode.md`** for the "Report-First / Watch Mode" onboarding the agency actually experiences.
> **Naming is parked.** See `NAME-SHORTLIST.md` for verified Gmail/domain availability.

---

## 0. The Non-Negotiable Architecture Rules

1. **Fewest data hops.** Google Ads MCC script → our ingest API → Supabase. GA4 Data API → Supabase. Nothing else. No Zapier. No middleman.
2. **Zero LLM in the math.** Every number is computed deterministically in Python or TypeScript. The LLM only writes prose and is only allowed to use numbers handed to it.
3. **One-line model swap.** `REPORT_MODEL` env var. `:free` model now, `anthropic/claude-sonnet-4` after Client #1 pays.
4. **No client passwords. No client API keys.** Ever.
5. **Never ask an agency to grant a person access when a script or service account will do.** Google Ads → script. GA4 → service account. That's it.

---

## 1. Workflow (who does what)

| Step | Where | Who | Time |
|---|---|---|---|
| Design landing + onboarding UI | Google AI Studio Build (connect GitHub repo) | You | 1–2 sessions |
| Push generated React to GitHub | AI Studio Build → GitHub | You | minutes |
| Paste each task block into mindshub cowork | mindshub cowork | You + mindshub cowork | 1–2 sessions |
| Connect Supabase + env vars | Supabase dashboard + Vercel | You | 30 min |
| Deploy | Vercel (GitHub-connected) | You | 5 min |
| Agencies onboard | Your live link | Agency | ~4 min |

---

## 2. Part A — Google AI Studio Build prompt (frontend)

Paste this into AI Studio Build. Tell it to connect your GitHub repo first so code lands in the repo from day one.

> Build a two-page marketing site for "OpsDesk", a service that automates monthly client reporting for small marketing agencies.
>
> **Design language:** dark, premium, "PEAK agency" aesthetic. Deep near-black background (#07080D), one indigo accent (#6366F1), one cyan accent (#22D3EE), Inter font, generous spacing, subtle glass cards with 1px white borders, no emoji, no stock photos, no gradients that look like 2019.
>
> **Page 1 — Landing (`/`)**
> - Sticky nav: logo wordmark "OpsDesk" left; links Product, How it works, Pricing, Start; CTA button "Start onboarding" (indigo).
> - Hero: headline "50 client reports. Zero account-manager hours." Subhead: "We pull Google Ads and GA4 straight from your client's accounts, reconcile the numbers, and deliver executive reports plus daily Slack alerts. $800/month for up to 50 clients."
> - Three stat cards: `$800/mo — up to 50 clients`, `100% async — zero meetings`, `~4 min — client onboarding`.
> - "How it works" section, 3 numbered steps: 1) Agency name + where reports go. 2) Paste one script into their Google Ads MCC, grant one GA4 viewer. 3) Reports arrive on the 1st.
> - Pricing card: $800/mo up to 50 clients, $15 per extra client, "Free 2-client sample report".
> - FAQ: Do you need our passwords? No. Read-only + service account only. Do you need a phone? No. Which platforms? Google Ads + GA4 today, Meta on request.
> - **Scroll transition (important):** the hero tears open along a diagonal glowing seam as the user scrolls, revealing the onboarding form underneath. Implement as a sticky full-height stage with two clip-path halves that translate apart on scroll, a 3px gradient seam line that ignites mid-scroll, and 60fps lerp damping. No button triggers it — scroll does.
>
> **Page 2 — Onboarding (`/onboard`)**
> - Step 1 form: Agency name, delivery method (Slack / Email), destination (Slack webhook URL or email). One button "Continue".
> - Step 2: shows two short blocks, each with a copy-to-clipboard code block and a copy button:
>   - Block A "Google Ads (2 min)": "Open your Google Ads Manager account → Tools & Settings → Bulk actions → Scripts → Create. Paste this script and run it once."
>   - Block B "GA4 (1 min)": "In GA4 → Admin → Property Access Management → Add users → paste this service account email → role: Viewer."
> - Step 3: "Connect detected" status panel — polls our status endpoint and shows detected ad accounts and GA4 properties with checkboxes to confirm client names.
> - Step 4: confirmation — "You're connected. First report lands on the 1st of next month."
> - Every code block must be prefilled server-side with the agency's ingest token. The client never types a token.
>
> **Requirements:** React + TypeScript + Tailwind. Mobile responsive. All copy from this brief. No lorem ipsum, no placeholder screenshots.

**Then:** push to GitHub, clone in VS Code, continue below.

---

## 3. Part B — Backend spec for mindshub cowork

Give mindshub cowork this spec verbatim, plus: "Work in small steps, run `npm run build` after each step, and stop and ask if a schema decision isn't covered here."

### 3.1 Project shape

```
opsdesk/
├─ app/
│  ├─ page.tsx                    # landing (from AI Studio Build)
│  ├─ onboard/page.tsx            # onboarding wizard
│  ├─ r/[token]/page.tsx          # public report link (token = agency slug)
│  ├─ admin/page.tsx              # our internal dashboard (password via Supabase Auth)
│  └─ api/
│     ├─ onboard/route.ts         # create agency + mint ingest token + return script
│     ├─ ingest/google-ads/route.ts   # POST from the MCC script
│     ├─ ingest/ga4/route.ts         # server-side pull from GA4 Data API
│     ├─ cron/daily/route.ts      # Vercel cron: alerts
│     ├─ cron/monthly/route.ts    # Vercel cron: reports
│     ├─ status/[agencyId]/route.ts    # discovery + mapping confirmation
│     └─ auth/...
├─ lib/
│  ├─ supabase.ts                 # server client (service role key)
│  ├─ model.ts                    # OPENROUTER CALL + 1-line model swap
│  ├─ math.ts                     # ALL deterministic calculations
│  ├─ alerts.ts                   # alert rules + thresholds
│  ├─ googleAds.ts                # GA4 Data API client (service account)
│  ├─ delivery.ts                 # Slack webhook + Resend email adapters
│  └─ report.tsx                  # branded HTML report renderer
├─ scripts/
│  └─ google_ads_mcc.js           # the pasted script (personalized per agency)
├─ supabase/schema.sql
└─ .env.example
```

### 3.2 Supabase schema

```sql
create table agencies (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  ingest_token text unique not null,
  delivery_method text not null default 'slack',   -- 'slack' | 'email'
  delivery_target text not null,
  brand_color text default '#6366F1',
  status text not null default 'pending',         -- pending|active|paused
  created_at timestamptz default now()
);

create table sources (            -- one row per connected platform
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,        -- 'google_ads' | 'ga4'
  status text not null default 'pending',
  last_sync_at timestamptz,
  detail jsonb default '{}'::jsonb,
  unique (agency_id, platform)
);

create table client_accounts (    -- discovered accounts/properties awaiting confirmation
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,        -- 'google_ads' | 'ga4'
  external_id text not null,     -- Google Ads customer id / GA4 property id
  account_name text not null,    -- as named in the source
  client_name text,              -- confirmed display name
  confirmed boolean default false,
  unique (agency_id, platform, external_id)
);

create table daily_metrics (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  platform text not null,
  metric_date date not null,
  spend numeric default 0,
  clicks numeric default 0,
  impressions numeric default 0,
  conversions numeric default 0,
  conversion_value numeric default 0,
  currency text default 'USD',
  unique (agency_id, client_account_id, metric_date)
);
create index on daily_metrics (agency_id, metric_date);

create table campaigns (          -- campaign-level rows from the script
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

create table alerts (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  rule_code text not null,
  severity text not null,        -- critical | warning | info
  message text not null,
  created_at timestamptz default now(),
  sent_at timestamptz,
  dedupe_key text unique         -- prevents repeat spam
);

create table reports (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  period text not null,          -- '2026-11'
  status text not null default 'generating', -- generating|ready|failed
  summary jsonb default '{}'::jsonb,
  html text,
  public_token text unique,
  created_at timestamptz default now(),
  unique (agency_id, period)
);

create table settings (key text primary key, value text);
insert into settings (key,value) values ('report_model','google/gemini-2.0-flash-exp:free');
```

### 3.3 Environment variables (`.env.example`)

```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
GOOGLE_SERVICE_ACCOUNT_JSON=        # full JSON, base64 or raw
GOOGLE_PROJECT_ID=
OPENROUTER_API_KEY=
REPORT_MODEL=google/gemini-2.0-flash-exp:free   # <-- THE ONE-LINE SWAP
RESEND_API_KEY=                      # optional, free tier 3k/mo
CRON_SECRET=
APP_URL=https://yourapp.vercel.app
```

### 3.4 The Google Ads MCC script (`scripts/google_ads_mcc.js`)

**Compliance note (verified Nov 2026):** Google sunset developer tokens on 9 Sep 2026 and prohibits hosted programmatic intermediaries that re-expose Google Ads API capabilities. We do **not** build a hosted Google Ads API connector. Google Ads data arrives **only** via a script running under the agency's own grant. Do not apply for a Cloud-project access level for a hosted multi-tenant service.

Ship a **personalized** copy per agency: the onboarding API fills `INGEST_ENDPOINT` and `INGEST_TOKEN` into the template and returns it as text. The agency copies the whole thing and pastes it once.

Requirements:
- Runs inside the agency's Google Ads Manager account (MCC). Uses `AdsManagerApp.accounts()` to enumerate **every** client account under that MCC.
- For each account, for the last 14 days, write daily rows.
- Also write campaign-level rows (name, status, spend, clicks, impressions, conversions, conversion value).
- Build a JSON payload and `POST` it to `INGEST_ENDPOINT` with header `Authorization: Bearer INGEST_TOKEN`.
- If the POST fails, catch, log the error into a sheet tab `failed_uploads` (with a timestamp) so nothing is silently lost, and throw a readable error.
- Make the date range and endpoint configurable at the top of the file with clear comments.
- **Search terms:** do NOT guess the API path. Before implementing search-term pulls, verify the exact resource path in Google's current Ads Script docs. If it is not straightforward, ship a fallback: ask the agency for a monthly Search Terms CSV export and parse it server-side. Label this as optional enhancement — v1 ships without it.

### 3.5 The ingest API (`POST /api/ingest/google-ads`)

- Auth: `Authorization: Bearer <ingest_token>`; look up agency by token; 404/401 otherwise.
- Validate body shape with Zod. Reject rows for unknown agency.
- Upsert into `daily_metrics` and `campaigns` on conflict.
- Upsert discovered accounts into `client_accounts` with `confirmed = false` (so the agency confirms names once).
- Update `sources.last_sync_at`.
- Return `{ok:true, rows_inserted, accounts_seen}`.
- Idempotent: re-running the script must not duplicate data.

### 3.6 GA4 Data API (`lib/googleAds.ts` → rename to `lib/ga4.ts`)

- Use a Google Cloud **service account** with the Analytics Data API + Analytics Admin API enabled.
- The agency grants that service account's email **Viewer** on their GA4 account (one step).
- Auth: service-account JWT → OAuth access token via the `google-auth-library` or raw JWT signed with the service account key. Do not add heavy deps if a raw implementation works.
- List accounts/properties: Analytics Admin API `accountSummaries.list` → `properties.list`.
- Pull daily metrics per property: `properties/{id}:runReport` with `dateRanges` (current month + previous month) and metrics `sessions,totalUsers,conversions,totalRevenue,bounceRate,engagementRate,eventCount`, dimension `date`.
- Cache the access token in memory until near expiry. Never log it.
- Upsert into `daily_metrics` and `client_accounts` (platform `ga4`).

### 3.7 Deterministic math (`lib/math.ts`) — ALL NUMBERS LIVE HERE

Compute per client:
- Spend, clicks, impressions, CTR, CPC
- Conversions, CPA, ROAS = revenue ÷ spend (revenue from **GA4**, never from the ad platform)
- MoM % change for every KPI (handle divide-by-zero → null, not 0)
- **Attribution gap:** (platform-reported conversion value − GA4 actual revenue) and as % of GA4 revenue
- Pacing: days elapsed vs days in month, expected spend vs actual
- 14-day rolling averages for every metric
- Wasted-spend estimate: spend on campaigns with 0 conversions
- Trend flags: spend up but revenue down, spend down but revenue up, CTR drop, CVR spike

The LLM never computes. It receives the finished scorecard JSON and writes sentences.

### 3.8 Alert rules (`lib/alerts.ts`) — the "Executive Ops Desk"

Run daily via Vercel cron at 07:00 UTC. Every rule produces a row in `alerts` with a `dedupe_key` like `zero_spend:{client}:{date}` so the same issue is never sent twice.

| rule_code | severity | trigger |
|---|---|---|
| `zero_spend_active` | critical | Active campaign, spend $0 for 24h |
| `cpa_spike` | warning | CPA > 1.5× its 14-day average |
| `spend_pacing` | warning | Yesterday's spend > 1.8× or < 0.4× the 14-day daily average |
| `ga4_tracking_dead` | critical | GA4 property with 0 sessions for 48h while Ads clicks > 0 |
| `attribution_gap` | warning | Platform value − GA4 revenue > 20% of GA4 revenue |
| `ctr_drop` | warning | CTR down > 30% vs 14-day average |
| `cvr_spike` | warning | Conversion rate up > 50% — verify tracking, not a win |
| `budget_exhausted` | info | Campaign budget consumed early in the day |
| `spend_up_rev_down` | critical | Spend up MoM while GA4 revenue down MoM |

Delivery: `lib/delivery.ts` → Slack incoming webhook (POST JSON to the agency's webhook) or Resend email. One message per agency per day, listing all new alerts grouped by severity. If Slack webhook fails, fall back to email, and log it.

### 3.9 Monthly report (`/api/cron/monthly`, **4th** of month, 09:00 UTC)

> **Why the 4th, not the 1st.** GA4 events take up to **72 hours** to process. A report generated on the 1st is missing the last 3 days of the previous month. Google's own guidance for scheduled GA4 emails is to send on the 4th. We report on the 4th and state the data cutoff date in the footer.
> The body must compute the **previous calendar month** correctly regardless of which day it runs.

> **Delivery — DECIDED: the report goes out as a LINK** (Slack and email both carry the same link). The link opens the web report at `/r/[token]`.
> **The report's output format is otherwise UNSPECIFIED — deliberately.** Earlier drafts imposed "must fit in one webpage / no PDF / no pagination" on the product. That rule governed our own chat replies, not the product. It is removed from product scope. V1 builds the web report below because a link needs somewhere to land. PDF, print, multi-page output: an unmade future decision — not built in V1, **not banned**.

1. For each active agency, for period `YYYY-MM`, gather per-client `daily_metrics` for current + previous month.
2. Run `lib/math.ts` → scorecard JSON per client. Every alert (CPA spike, leads drop, …) also carries deterministic **drivers** — the top campaigns/channels that caused the move — plus a plain-English `investigation` line. That is the input to step 3b.
3. **Enforce the LLM boundary:** build the prompt with the scorecard JSON and the instruction "use only these numbers; if something is missing, say so." Send with `response_format: {type:'json_object'}` asking for `executive_summary`, `what_won`, `what_to_watch`, `next_actions[3]`, `client_email_draft`. Parse defensively; on failure, **fall back to a deterministic template** so a report never fails to generate.
   **The executive summary is a translation, not a recap** (product scope): what happened, what it means for the client's business, what to do next — for a reader who never looks at charts.
3b. **Pre-send sanity check (product scope).** Before any link goes out, review every anomaly against its `drivers` + `investigation`. If the data explains the move, the report states the cause in plain words. If it cannot, the report says so plainly and the agency email lists it at the top. **Never send a silent spike or drop.**
4. Render branded HTML: agency brand color, client name, period, 4 KPI tiles, alerts section, executive summary, channel + campaign breakdown table, what won, what to watch, 3 next actions, and a copy-paste client email draft. In that order. Must render readably on a phone — the client's client reads it on a phone.
   **The report must state its data cutoff date** — the newest date the underlying rows actually cover — and name any source that is behind. Never present stale numbers as current. If we lack current data for a client, the report says what it has and when it stops; it never guesses and never silently carries old numbers forward.
   **Customizable views (product scope).** Read `report_config` (JSONB, client row): `compareBasis` = `'prior_month'` (default) | `'prior_year'` | `'custom'` — every comparison uses it and is labeled ("vs February 2026"); `offlineNote` = free text in the reconciliation panel explaining conversions ad tracking cannot see (phone, walk-in, CRM-closed). Config-driven, never per-client code.
5. Store HTML + summary in `reports`, mint `public_token`, and **do not email the client automatically** — email the agency with the **report link** and the client email draft to send. (Agency stays in control of their client relationship.) Slack delivers the same link.
6. Public report page `/r/[token]` must be readable with no login. No internal notes, no other clients' data, no agency pricing.

### 3.10 The LLM layer (`lib/model.ts`)

```ts
const MODEL = process.env.REPORT_MODEL ?? 'google/gemini-2.0-flash-exp:free';
// after Client #1 pays: anthropic/claude-sonnet-4  — one-line change, nothing else
```
- OpenRouter `POST https://openrouter.ai/api/v1/chat/completions`.
- Always pass `response_format: {type:'json_object'}`.
- Timeout 45s, one retry, then deterministic fallback.
- Never let the model emit numbers that aren't in the scorecard. Post-process: strip any number in the generated text that does not appear in the scorecard JSON (log what was stripped).

### 3.11 Supabase + Vercel wiring

- Supabase: free project, region closest to your clients, service role key only in Vercel env vars.
- Row Level Security: enable on all tables. The public report route uses the service role key server-side only. Never expose the service role key to the browser.
- Auth for `/admin`: Supabase Auth, email + password, one operator account.
- Vercel: import the GitHub repo, add env vars, deploy. `vercel.json`:
```json
{ "crons": [
  { "path": "/api/cron/daily", "schedule": "0 7 * * *" },
  { "path": "/api/cron/monthly", "schedule": "0 9 4 * *" }
]}
```
Vercel Hobby allows daily crons; monthly on the 4th is fine at 09:00 UTC. **Hobby allows only 2 cron jobs — this is exactly our count.** If a third is ever needed (e.g. the mailbox poll), **fold it into `/api/cron/daily`**, do not add a third job.
- All cron routes verify the `CRON_SECRET` header.

### 3.12 mindshub cowork build order (paste this as the task list)

1. Scaffold Next.js + TypeScript + Tailwind in the existing repo. Keep the AI Studio Build landing page.
2. Add `supabase/schema.sql`, run it in the Supabase SQL editor.
3. Add `lib/supabase.ts`, `lib/math.ts` (with unit-checkable functions), `lib/model.ts`.
4. Add `/api/onboard` → creates the agency, mints the token, returns the personalized script text + GA4 service-account email.
5. Add `/api/ingest/google-ads` + the MCC script template. Also add the universal `POST /api/ingest/[platform]` endpoint (Make-as-OAuth model: body `{ agency_id, client_id, date_range, metrics[] }`, per-agency ingest token auth) — same upsert as every other path. See `02-BUILD/specs/product-flow.md`.
6. Add `/api/ingest/ga4` and the GA4 service-account client.
7. Add `/api/status/[agencyId]` + the confirmation UI step in `/onboard`.
8. Add `/api/cron/daily` + `lib/alerts.ts` + `lib/delivery.ts`.
9. Add `/api/cron/monthly` + `lib/report.tsx` + `/r/[token]`.
10. Add `/admin` (auth-gated): agencies list, mapping confirmation, report history, manual "generate report now".
11. Wire the onboarding page to the real endpoints.
12. `npm run build` must pass. Write a short `README.md` with the account-setup checklist.

---

## 4. Account setup checklist (no phone required)

- [ ] Master email (the one you already open on a computer)
- [ ] Google Account — "Use my current email instead of creating a Gmail"
- [ ] Google 2-step verification → Microsoft Authenticator (Windows/Mac app) or a passkey. **Not SMS.**
- [ ] Google Cloud project → enable **Analytics Data API**, **Analytics Admin API**, **Google Sheets API**; create a **service account**; save the JSON key.
- [ ] Google Ads MCC — create your own manager account (this is where you run YOUR script during testing)
- [ ] GitHub account, Vercel account, Supabase account
- [ ] OpenRouter key (free model), Google AI Studio key, Groq key
- [ ] Resend account (optional, free tier) — or skip and use Slack only for v1
- [ ] Slack workspace (optional, only if you want your own alerts)

**Deferred until Client #1 pays:** ~$5 prepaid SIM → Facebook Business Account → Meta Business Portfolio → app → `ads_read` → Business Verification → App Review. Then add Meta as a third source and a third block on the onboarding page.

---

## 5. Definitions of Done

- [ ] An agency can go from landing page to connected in under 4 minutes without ever seeing a token they have to type.
- [ ] Their client roster auto-populates and they confirm names with one click.
- [ ] A daily alert fires on a seeded broken account, arrives in Slack, and does not repeat the next day.
- [ ] A monthly report generates for a seeded agency with correct arithmetic, zero hallucinated numbers, and a working public link.
- [ ] Swapping `REPORT_MODEL` changes the report prose with zero other code changes.
- [ ] Total infra cost at 50 clients across 2 agencies: **$0 + AI model only.**

---

## 6. Risks and their answers

| Risk | Answer |
|---|---|
| Google Ads MCC script breaks on a UI change | Script is per-agency and versioned; template is regenerated from our repo, agencies re-paste. |
| GA4 service account can't see a property | Agency grants Viewer at **GA4 Account** level, not property level, so all properties inherit. |
| Client names don't match accounts | Confirmation step with checkboxes; agency renames once. |
| LLM invents numbers | Post-process strips unknown numbers; deterministic fallback template on any failure. |
| Meta stays blocked | Not on the critical path. Google + GA4 is a complete, sellable product. |
