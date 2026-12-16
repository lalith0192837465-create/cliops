# TASK-03 — Make.com Ingest (the ONLY data path in V1)

**Paste everything between the markers into mindshub cowork.**

=== PASTE INTO MINDSHUB COWORK ===

This block is self-contained. Do not ask for files. Everything you need is below.

=== INLINE SPEC: product in 3 moments ===
1. Onboard + input data — one page. Agency name, report destination, then the Make connection (one OAuth click per platform).
2. "We take it from here" — the page hands off. The agency can watch, stop us, or intervene.
3. The app does the work and drafts the reports — ingest → math → anomaly sanity-check → plain-English executive summary → branded report link + ready-to-send email draft.

Product scope (locked): (a) executive summaries = charts translated to plain English + next steps; (b) anomaly sanity-checks before any link goes out — every alert carries drivers (which campaigns/channels moved the metric) and a plain-English explanation, or an honest "the data cannot explain this"; (c) customizable views — date comparisons (prior month default, prior year, custom, always labeled) and offline-conversion notes (phone, walk-in, CRM-closed).

Delivery: reports go out as a LINK (`/r/[token]`, no login). Output format otherwise unspecified — no PDF rule in the product. PDF/print is a future decision, not banned.
=== END INLINE SPEC ===

Context: V1 has EXACTLY ONE data path. Make.com pulls raw metrics from every ad platform (Google Ads, Meta, GA4, GSC, LinkedIn, whatever) and `HTTP POST`s them to our endpoint. No MCC scripts, no service-account keys, no CSV parser, no mailbox poller in V1 — those are documented later options, not build items. We never hold ad-platform credentials: OAuth lives in Make.

Already built: scaffold, Supabase schema, `lib/supabase.ts`, `lib/auth.ts`, `lib/ingest.ts`, `POST /api/onboard`, client roster + mapping.

TASK 1 — `POST /api/ingest/[platform]`

- `platform` is one of: `google_ads`, `meta`, `ga4`, `gsc`, `linkedin`, `microsoft`, `tiktok`, `amazon`, `other`. Unknown value → 400.
- Auth: `Authorization: Bearer <token>`. The token maps to ONE agency (`ingest_token_hash` on `agencies`; store hash, show plaintext once at onboarding, regenerable via admin). Constant-time comparison. Wrong/missing token → 401. Never log the token.
- Request body:
```json
{
  "account_ref": "123-456-7890",
  "rows": [
    {
      "date": "2026-11-01",
      "campaign_id": "c-1", "campaign_name": "Brand Search",
      "spend": 120.50, "impressions": 10000, "clicks": 320,
      "conversions": 12, "conversion_value": 900,
      "sessions": 300, "users": 250, "revenue": 850
    }
  ]
}
```
- `account_ref` is the platform's own account id. Resolve it to `client_account_id` via the existing mapping (same lookup `lib/ingest.ts` already uses).
  - **Unknown account:** do NOT drop the data. Create a placeholder `client_accounts` row with `status='unmapped'`, upsert rows with `client_id` null, and raise the `new_account_detected` alert so the mapping UI can confirm it. Call `backfillClientIds(agencyId)` after any mapping change (helper exists from Task 02).
  - **Mapped account:** copy `client_id` onto every row.
- Upsert `daily_metrics` keyed on `(agency_id, client_account_id, metric_date)` — account-level rows have `campaignId = null`; campaign-level rows also upsert into `campaigns` keyed on `(agency_id, external_id, metric_date)`. **Same upsert helpers as `lib/ingest.ts`. If the keying there is awkward for JSON input, refactor `lib/ingest.ts` — do NOT write a second upsert.**
- Idempotent: POSTing the same rows twice updates, never duplicates. Enforce with the upsert key, not with request dedup.
- Reject rows with unparseable dates, negative spend, or `NaN`. Max payload 1 MB / 10,000 rows → 413. Malformed JSON → 400. Partial-bad rows: skip the bad ones, ingest the good ones, return the counts (never silently swallow).
- Log every call to `ingest_log`: `agency_id`, `platform`, `account_ref`, row count, status, timestamp.
- Response: `200 { received, upserted, skipped, account_status: 'mapped'|'unmapped' }`.

TASK 2 — `GET /api/status/[agencyId]` additions

Per platform per account: `last_ingest_at`, rows this month, `account_status`, quarantine count. Overall health: `data_fresh_through` (newest `metric_date`). This is what the onboarding page shows after "we take it from here" — the agency sees data arriving.

TASK 3 — `POST /api/onboard` additions

After the minimum fields (agency name + report destination) the response now includes the **ingest kit** for the Make step:
- `ingest_url` (e.g. `https://<host>/api/ingest/google_ads`), shown per platform
- `ingest_token` (plaintext, shown ONCE)
- `make_steps_url` → points at `make/README.md` hosted under `/docs/make` (static)
This is the ONE access step the agency performs: connect their ad accounts in Make (OAuth, Make's login screens) and point the scenario at our URL with the token.

TASK 4 — `make/README.md` + `make/` scenario guides

Write plain-language, screen-by-screen Make instructions an agency owner can follow in 10 minutes:
1. Create/import the scenario (provide `make/blueprint-generic.json` if you can produce a valid Make export; instructions are the deliverable either way).
2. Per platform (at minimum **Google Ads, Meta, GA4, GSC**): which Make module to add, how to connect the account (Make's OAuth screen — we never see the password), which fields to map into our JSON body, and how to set the schedule (monthly on the 1st, or weekly — their choice).
3. The final HTTP module: method POST, our `ingest_url`, header `Authorization: Bearer <token>`, body mapping table.
4. A "test it" section: run once, then check `/api/status/[agencyId]` for `last_ingest_at`.
Keep it copy-paste friendly. No screenshots needed.

Constraints:
- **We never hold, request, or store ad-platform credentials.** OAuth happens in Make. Our only secret is the ingest token.
- **No Google Ads Developer Token. No MCC scripts. No service accounts. No CSV parser. No mailbox.** Those are later options (see the parked later options (not built in V1)) — do not build them now.
- Everything else in the pipeline (math, reconciliation, reports) reads `daily_metrics` and must not care where rows came from.
- Money is $0. Make free tier (≈1,000 credits, 2 active scenarios) is the plan; the scenario should pull per-account aggregated rows, not per-campaign-per-day, unless the module returns that cheaply.

When done, print: files created, the route list, the exact JSON body shape, and any decision the spec left open.

=== END PASTE ===

---

## Definition of Done

- [ ] `POST /api/ingest/google_ads` (and `meta`, `ga4`, `gsc`) accepts the body above with a valid token and upserts `daily_metrics` + `campaigns`
- [ ] Same payload twice → no duplicates (upsert keys prove it)
- [ ] Bad token → 401. Unknown `account_ref` → placeholder + `new_account_detected` alert + rows retained with `client_id` null
- [ ] Malformed row skipped and counted, good rows ingested
- [ ] `ingest_log` records every call; token never appears in logs
- [ ] `GET /api/status/[agencyId]` shows `last_ingest_at` + `data_fresh_through`
- [ ] `make/README.md` walks an agency from zero to a successful test POST for all 4 core platforms
- [ ] No MCC script, service account, CSV parser, or mailbox code anywhere
- [ ] `npm run build` succeeds
