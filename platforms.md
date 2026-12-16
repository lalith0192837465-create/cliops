# PLATFORMS — Connectors and Multi-Platform Data
**Companion to `02-BUILD/specs/backend.md`.** Read both before building.
**Core principle: one platform-agnostic fact table, one math layer, one report renderer. Every new platform is a connector, not a rewrite.**

---

## 0. Why Multi-Platform Is the Product (Not Scope Creep)

A single agency running 40 clients across Meta, Google, TikTok, LinkedIn, and Amazon gets five different answers to the same question: *"How many leads did we get?"*

| Platform says | Google says | Meta says | GA4 says |
|---|---|---|---|
| 118 conversions | 142 conversions | 96 conversions | 74 actual sessions converted |

**The gap between those numbers is the thing agencies cannot fix on their own.** They need one number they can put in front of a client, and they need to know which platform is over-claiming.

So our job is not "pull data from 30 platforms." Our job is:
1. Pull enough platforms that the reconciliation is credible.
2. Compute the gap deterministically.
3. Say who is over-claiming and by how much.
4. Flag waste (spend with no GA4-verified outcome).

Every extra platform increases the value of the report **and** the switching cost of leaving us. Platform count is a moat.

**Target: 3 live API connectors at launch (Google Ads, GA4, Search Console) + universal CSV intake + Meta as the first API expansion.** Not 30 integrations. That would take 9 months and $0 clients.

---

## 1. Source Connector Types (only 5)

| Type | How it authenticates | Platforms using it |
|---|---|---|
| `script` | Agency runs our script in their own console; it POSTs to our API | Google Ads (MCC script) |
| `service_account` | Agency adds a machine identity as a read-only user | GA4, Google Search Console |
| `email_export` | Agency schedules a platform report to email our mailbox; we poll it | Google Ads, GA4 (see `01-DECISIONS/scheduled-export-delivery.md`) |
| `oauth` | Agency authorizes our app in their platform's UI | Microsoft Ads, TikTok, LinkedIn, Reddit, Pinterest, Snap, X, Amazon, Criteo, Taboola |
| `csv_upload` | Agency exports a report and uploads it | **Every platform, always available** |
| `manual` | We log numbers ourselves | Pre-onboarding sample reports |

> **Meta and LinkedIn are deferred for now (Dec 10).** Live verification may require business details, a phone, documents, and HTTPS — the $0 budget covers none of that, and **no domain or SIM purchase is planned or approved**. Meta ships at launch via **CSV + the Make pull path** (Make handles OAuth; we never touch credentials) and via scheduled export. Direct API connectors move to Phase 4.5, funded by Client #1, only with explicit approval of any spend. `99-ARCHIVE/meta-linkedin-setup.md` has the full path, ready to execute when the budget allows. **Do not start Meta work before then.**

> **Note on Google Ads:** developer tokens were sunset 9 Sep 2026. Access is now a Cloud-project level (Test → Explorer → Basic → Standard), and Google prohibits **hosted programmatic intermediaries** that re-expose Google Ads API capabilities. We therefore do **not** build a hosted Google Ads API connector. Google Ads arrives only via a script run under the agency's own grant. See `02-BUILD/specs/onboarding-access.md` §8.
> **Note on setup effort:** every connector's auth reduces to *the owner granting one identity*. Everything after that is ours to do. See `02-BUILD/specs/onboarding-access.md` for the three setup modes and the white-glove flow.

**`csv_upload` is the universal fallback and it is not a compromise.** Every ad platform on earth has an Export button. On day 1, we can serve an agency running Google + Meta + TikTok + LinkedIn by having them upload 4 exports. The math layer, reconciliation, alerts, and reports are identical whether the numbers came from an API or a CSV.

This is how we cover 30 platforms with 3 integrations.

---

## 2. Platform Tiers — Honest Status

### Tier 1 — Live at launch. $0. No approval. No token.

| Platform | Connector | Our ask of the agency | Onboarding time |
|---|---|---|---|
| **Google Ads** | `script` — MCC script, **no developer token** | Paste 1 script into their MCC | ~2 min |
| **GA4** | `service_account` — Data API + Admin API | Add service-account email as **Viewer** at account level | ~1 min |
| **Google Search Console** | `service_account` | Add service-account email as **Full** user | ~1 min |
| **AI Discovery** | derived from GA4 + GSC | *(no extra step — comes free with the two above)* | 0 |

**Note on Search Console:** it is the single cheapest add-on here. It is free, needs the same service account we already have, and it unlocks the **Generative AI performance report** (AI Overviews + AI Mode impressions) which is otherwise invisible. That alone justifies the service account.

### Tier 2 — Meta. The blocker is identity, not API.

| Step | Status | Cost / Time |
|---|---|---|
| Facebook profile for our business | Deferred to Phase 4.5 — no SIM purchase approved | $0 |
| Business Portfolio (was Business Manager) | Needs a Facebook profile | 10 min once we have one |
| Our own app + `ads_read` + `business_management` | Needs a Portfolio | 30 min |
| System user token | Needs a Portfolio | 15 min |
| Business Verification | Needs legal name, address, phone, website, 1 business doc | 3–10 business days |
| App Review → Advanced Access | Needs a screen recording of the read-only flow | 1–3 business days |
| Agency grants us access | Agency adds **our Portfolio ID** as partner → "View performance" on each ad account | 2 min per agency |
| **Total elapsed** | | **~2–3 weeks, mostly waiting on Meta** |

**Why Meta is worth the wait:** it is usually the largest line item on an agency's media plan. A report that reconciles Meta + Google + GA4 is worth $800/mo. A report that reconciles only Google + GA4 is worth maybe $400/mo.

**Interim (works today, zero setup):** agency exports Meta Ads Manager → CSV → uploads to our portal. Our reconciliation logic treats CSV-sourced Meta data identically to API-sourced Meta data. We look fully competent on day 1.

**Do NOT create a throwaway Facebook profile.** Meta's own guidance says a shared or inauthentic profile violates their rules, and if it gets restricted, everything tied to it dies. If we use a Facebook identity, it is a real one with a real business name — and it waits for Phase 4.5 with explicit spend approval — no SIM or domain purchase is planned today.

### Tier 3 — OAuth platforms. Free to build, 2–10 business days approval each.

| Platform | Developer token needed? | Approval lead time | Notes |
|---|---|---|---|
| **Microsoft Ads (Bing)** | **Yes** — Developer Token + Entra ID app + OAuth. First-party: instant. Agency managing other advertisers' accounts: **up to 5 business days** | 1–5 days | SOAP API enters feature freeze **Oct 1 2026**, decommissioned **Jan 31 2027** → build the new **REST** API only. Reporting v13 REST does **not** support client_credentials; needs auth_code + `offline_access`. |
| **TikTok Ads** | TikTok Marketing API app + `ads_read` | 3–7 days | |
| **LinkedIn Ads** | Partner app application | 5–10 days | B2B — highest-value per client |
| **Reddit Ads** | Developer access request | 3–5 days | |
| **Pinterest Ads** | Business API access | 3–5 days | |
| **Snapchat Ads** | Developer token | 3–7 days | |
| **X Ads** | Developer access | 3–5 days | |
| **Amazon Ads** | Marketing API registration (brand or agency) | 1–2 weeks | Retail media — high value |
| **Walmart Ads** | Walmart Connect partner | 2+ weeks | |
| **Criteo** | Marketing API | 3–5 days | |
| **Taboola / Outbrain** | Native APIs | 3–5 days | |
| **Apple Search Ads** | Apple Ads API token | 1–2 weeks | |
| **Spotify / Roku / The Trade Desk / Magnite / PubMatic** | Partner/contract gated | weeks–months | Defer. Not agency-direct spend in most cases. |

**Build order for Tier 3:** Microsoft Ads (smallest, but every agency has some Bing spend) → LinkedIn (highest value per client) → TikTok → Amazon. Everything else waits for a client to actually ask.

### Tier 4 — Not on the roadmap. Say so out loud.
Quora Ads, Nextdoor Ads, X (retired), DSP-direct deals, affiliate networks, offline media, out-of-home. If a client asks, we take a CSV upload. That is the honest answer and it is a good answer.

---

## 3. The AI Search & Answer Engines Line Item

This is a genuine differentiator and it is nearly free to deliver. Agencies are being asked by clients *"are we showing up in ChatGPT?"* and nobody can answer.

### What is measurable today, for free

| Signal | Source | Since | Gives us |
|---|---|---|---|
| **AI Assistant referrals** | GA4, `Session default channel group = AI Assistant` (auto-created in the default channel group). Sources: `chatgpt.com`, `gemini.google.com`, `claude.ai`, `perplexity.ai`, `copilot.microsoft.com` | **May 13 2026** (forward-only, not retroactive) | Sessions, engaged sessions, key events, revenue from AI referrals |
| **AI Overviews / AI Mode impressions** | Google Search Console → **Generative AI performance report** (impressions only, by page / country / device / date) | Data from **May 18 2026**, all sites by **Aug 31 2026** | How often the client's pages surface in Google's AI answers |
| **Branded query trend** | GSC + GA4 | always | Proxy for AI-driven brand interest |

### What is NOT measurable, and we must not pretend otherwise
- **No API reports a site's presence inside ChatGPT / Perplexity / Gemini answers.** No impression count, no position, no share of voice. That does not exist publicly.
- **AI Overviews clicks cannot be separated from normal organic clicks in GA4.** They arrive as `google / organic`. Only GSC's AI report separates *impressions*.
- **AI Assistant channel is not retroactive.** Sessions before the property's cutover date sit in `Referral`. Any MoM trend that crosses the cutover is a reclassification artefact, not growth. **Our math layer must detect the channel's first-appearance date and flag the comparison.**
- **OpenAI now serves ads** and warns that ad-review crawler traffic can be classified as paid traffic. So some `chatgpt.com` sessions are not prospects. We should label AI traffic as "AI referral sessions," never as "AI leads."

### How we sell it
> "Here is how many people arrived from ChatGPT, Gemini, Perplexity, and Claude this month — with sessions, conversions, and revenue. And here is how often you appeared in Google's AI answers. We cannot see inside ChatGPT's answers, and we will not pretend we can. Here is what *is* measurable."

That is a confident, precise answer. Agencies will pay for it because nobody else gives it, and it is a 30-minute build on top of data we already pull.

---

## 3b. Setup Effort — the White Glove Feature

**Every platform's auth reduces to one grant by the account owner.** Everything after that grant is ours to do. This is a headline feature, not a convenience: every competing tool (Windsor, Coupler, Dataslayer, Supermetrics, Whatagraph) makes the agency do the integration work themselves.

| Mode | Who works | Agency time | Our time |
|---|---|---|---|
| **A — Self-Serve** | Agency grants one identity themselves, guided by pre-filled copy blocks | 3–4 min | 0 |
| **B — White Glove (async)** | Agency grants the identity + replies to one email with their roster. We build the mapping, populate names, set brand colour, confirm within 1 business day. Or we send a 90-second screen recording of the exact clicks. | 2 min | ~20 min |
| **C — CSV Intake** | Agency uploads an export. No permissions at all. Works for every platform including Meta. | 5 min/client | 0 |
| **D — Live screen-share** | We walk them through it on a call. Rare. Log every occurrence — if it happens more than twice a month, B is failing. | 30 min | 30 min |

**Guardrails:** read-only only (never Admin/Advertiser/Standard on a client ad account, except an explicitly opt-in written Standard MCC grant); no shared credentials ever; credentials server-side only; one named identity per platform, revocable in one click; per-agency data isolation; written access grant stating exactly which platforms and roles.

Full spec: `02-BUILD/specs/onboarding-access.md`.

---

## 4. Platform-Agnostic Schema

Replaces the single-platform tables in `02-BUILD/specs/backend.md` §3.2. Everything below is platform-agnostic. A new platform writes rows; it never changes the schema.

```sql
create table sources (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,           -- 'google_ads'|'ga4'|'gsc'|'meta'|'tiktok'|'linkedin'|'microsoft_ads'|'amazon'|...
  connection_kind text not null,    -- 'script'|'service_account'|'email_export'|'oauth'|'csv_upload'|'manual'
  status text not null default 'pending',   -- pending|active|error|paused
  external_ref text,                -- MCC id, GA4 account id, MS customer id, ...
  last_sync_at timestamptz,
  detail jsonb default '{}'::jsonb, -- platform-specific extras (email, sheet id, cc id, ...)
  unique (agency_id, platform)
);

create table client_accounts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid references agencies(id) on delete cascade,
  source_id uuid references sources(id) on delete cascade,
  platform text not null,
  external_id text not null,        -- ad account id / GA4 property id / site url
  account_name text not null,
  client_name text,                 -- agency-confirmed display name
  currency text default 'USD',
  confirmed boolean default false,
  unique (agency_id, platform, external_id)
);

-- THE universal fact table. One row = one entity x one day x one platform.
create table metric_rows (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  platform text not null,
  metric_date date not null,
  grain text not null,              -- 'account'|'campaign'|'adset'|'ad'|'keyword'|'search_term'|'placement'|'device'|'country'|'landing_page'
  external_key text not null default '',   -- platform id of the entity ('' for account grain)
  entity_name text,
  spend numeric default 0,
  impressions numeric default 0,
  clicks numeric default 0,
  conversions numeric default 0,   -- PLATFORM-CLAIMED conversions
  conversion_value numeric default 0, -- PLATFORM-CLAIMED value
  sessions numeric default 0,
  users numeric default 0,
  revenue numeric default 0,        -- FIRST-PARTY revenue. Only GA4/GSC writes this.
  currency text default 'USD',
  dimensions jsonb default '{}'::jsonb,   -- anything platform-specific we want to keep
  unique (agency_id, client_account_id, grain, metric_date, external_key)
);
create index on metric_rows (agency_id, metric_date);
create index on metric_rows (agency_id, platform, grain);

create table metric_budgets (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  client_account_id uuid references client_accounts(id) on delete cascade,
  platform text not null,
  external_key text not null,
  daily_budget numeric,
  monthly_budget numeric,
  updated_at timestamptz default now(),
  unique (agency_id, client_account_id, platform, external_key)
);

create table raw_uploads (
  id bigserial primary key,
  agency_id uuid references agencies(id) on delete cascade,
  platform text not null,
  file_path text not null,
  period_start date,
  period_end date,
  status text not null default 'pending',  -- pending|parsed|rejected
  rows_parsed int default 0,
  error text,
  created_at timestamptz default now()
);
```

**Invariants that keep this honest:**
1. `revenue` is written **only** by GA4 and GSC. Never by an ad platform. Platform-reported money lives in `conversion_value`.
2. `conversions` is always the platform's own claim, never ours.
3. `grain = 'account'` rows are the canonical daily totals. Everything else is a breakdown.
4. `currency` is per-account, not global. EUR accounts must not be summed into USD totals without a rate table. **Add a `fx_rates` table keyed by (date, from_ccy, to_ccy) before any multi-currency client.** If no rate exists, flag it — never guess.

---

## 5. Connector Contract

Every connector is one file with the same shape. mindshub cowork should implement this interface literally.

```ts
// lib/connectors/types.ts
export interface DailyRow {
  platform: string;
  externalAccountId: string;
  accountName: string;
  date: string;              // YYYY-MM-DD
  grain: 'account'|'campaign'|'adset'|'ad'|'keyword'|'search_term'|'placement'|'device'|'country'|'landing_page';
  externalKey: string;
  entityName?: string;
  spend?: number;
  impressions?: number;
  clicks?: number;
  conversions?: number;      // platform-claimed
  conversionValue?: number;  // platform-claimed
  sessions?: number;
  users?: number;
  revenue?: number;          // only GA4/GSC
  dimensions?: Record<string, unknown>;
}

export interface Connector {
  platform: string;
  connectionKind: 'script'|'service_account'|'oauth'|'csv_upload'|'manual';
  /** Pull rows for the given window. Must be idempotent. */
  pull(ctx: ConnectorCtx, from: string, to: string): Promise<DailyRow[]>;
  /** Optional: list the accounts/properties this connection can see. */
  discover?(ctx: ConnectorCtx): Promise<DiscoveredAccount[]>;
  /** Optional: budgets for pacing alerts. */
  budgets?(ctx: ConnectorCtx): Promise<BudgetRow[]>;
}
```

**Rules the mindshub cowork build must obey:**
- No connector imports another connector. Shared helpers go in `lib/connectors/shared/`.
- No connector writes to `reports` or `alerts`. They only produce rows. The math layer and alert engine own those tables.
- Every connector's `pull()` is **idempotent** — re-running over the same window must produce identical rows, not duplicates.
- Every connector normalizes currency to the account's currency. No FX conversion inside connectors. FX happens once, in the math layer.
- A connector that fails must throw a typed error with a human-readable message. The ingest layer records it on `sources.status = 'error'` and keeps the last good data.

---

## 6. New API Routes

```
POST /api/onboard                      create agency, mint token, return per-platform instructions
POST /api/ingest/google-ads            MCC script → rows
POST /api/ingest/ga4                   service-account pull → rows
POST /api/ingest/gsc                   service-account pull → rows
POST /api/ingest/meta                  future: Meta API → rows
POST /api/ingest/generic               future: OAuth platforms → rows
POST /api/uploads                      CSV upload → parse → rows (any platform)
GET  /api/status/[agencyId]            discovery + name confirmation
POST /api/cron/daily                   alerts
POST /api/cron/monthly                 reports
GET  /api/cron/sync                    scheduled re-pull of every active source
GET  /r/[token]                        public report
```

**`POST /api/uploads` is the most important route for coverage.** It must accept a CSV per platform, map columns by a per-platform alias table, and write `metric_rows` at `grain='account'` (plus `search_term` grain where the export includes it). Column aliases live in `lib/connectors/csv/aliases.ts` so adding a platform is a data change, not a code change.

---

## 7. Math Layer Changes (Platform-Agnostic)

Everything in `02-BUILD/specs/backend.md` §3.7 still applies, with these generalizations:

| Metric | Rule |
|---|---|
| Blended CPA | `total spend across all platforms ÷ GA4 revenue-derived conversions` |
| Blended MER / ROAS | `GA4 revenue ÷ total spend` — **GA4 only** |
| **Attribution gap** | `Σ(platform conversion_value across ALL platforms) − GA4 revenue`, and as % of GA4 revenue |
| **Over-claiming score** | Per platform: `platform conversion_value ÷ GA4 revenue`. >1.0 = platform claims more than reality. Rank platforms by over-claim. **This is the headline finding.** |
| Platform share of spend | `platform spend ÷ total spend` |
| **Wasted spend** | `spend on entities with 0 GA4-attributed outcomes` — requires matching entity-level rows to GA4 outcomes; ship a simple version first (account-level: spend with 0 GA4 conversions), then refine |
| **AI referral sessions** | GA4 rows where `session_source` ∈ AI list → sessions, key events, revenue |
| **AI answer impressions** | GSC generative AI report → impressions per page, WoW change |
| **AI channel cutover** | Detect first date the AI Assistant channel appears. Flag any MoM comparison that crosses it as unreliable |
| Currency | Convert to the agency account currency via `fx_rates` at read time. Missing rate → flag, never guess |
| Division by zero | Return `null`, never `0`. The renderer shows "n/a" |

---

## 8. Alert Rules (Platform-Agnostic)

Same rules as `02-BUILD/specs/backend.md` §3.8, plus:

| rule_code | severity | trigger |
|---|---|---|
| `platform_claim_exceeds_reality` | warning | A single platform's conversion_value > GA4 revenue by >20% |
| `gap_widened` | warning | Total attribution gap grew >10pp MoM |
| `platform_silent` | critical | Platform reports >0 clicks but 0 rows ingested for 48h (broken sync, revoked token, or platform-side outage) |
| `ai_channel_cutover` | info | First appearance of AI Assistant channel — flags the comparison as unreliable from this date |
| `ai_traffic_drop` | warning | AI referral sessions down >40% vs 28-day average |
| `multi_currency_unresolved` | warning | A client account has no FX rate for the reporting period |
| `upload_overdue` | info | A CSV-source platform has no upload in the current period |

`platform_silent` is the highest-value new alert. It is the one agencies cannot detect themselves — it is our monitoring layer earning its keep.

---

## 9. Build Order Addition (extend `02-BUILD/specs/backend.md` §3.12)

Insert after step 6 (GA4 connector):

**6b.** Add the `gsc` service-account connector + Search Console API pull (Search Analytics + Generative AI report).
**6c.** Add `POST /api/uploads` + `lib/connectors/csv/` with column aliases for Google Ads, Meta Ads Manager, GA4, and TikTok. Four aliases sets prove the pattern.
**6d.** Add `fx_rates` table + currency normalisation in the math layer.
**6e.** Add the platform-agnostic math rules (§7) and the new alerts (§8).
**9b.** Add the AI Discovery section to the report renderer: AI referral table + AI answer impressions table + the "we cannot see inside ChatGPT" disclaimer.
**13.** Add `Meta` as a `csv_upload` source so Meta clients work before the API is live.

Then, only after Client #1 pays AND spend is explicitly approved: **Phase 4.5** — verify Meta's current requirements, register a Facebook Business account, create the Portfolio + app, Business Verification, App Review, ship the `meta` connector, and make Meta a first-class API source in the onboarding page.

---

## 10. Definition of Done (multi-platform additions)

- [ ] An agency running Google + Meta + TikTok + LinkedIn can onboard **today** via CSV uploads and get a full cross-platform reconciliation report.
- [ ] The report names which platform is over-claiming, by how much, and what to do about it.
- [ ] Adding a 5th platform requires **one new alias row + one connector file**, with zero schema changes and zero math-layer changes.
- [ ] The AI Discovery section appears with real numbers and an honest limitations note.
- [ ] Switching `REPORT_MODEL` changes the prose and nothing else.
- [ ] `platform_silent` fires on a seeded disconnected source.
- [ ] No report ever states a number that is not in `metric_rows`.
