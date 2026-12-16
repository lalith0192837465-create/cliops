# PRODUCT FLOW — Three Moments (Make-simple)
**Status: LOCKED (Dec 10).** This is the whole product. Anything not in here is not the product.

---

## The flow, in one breath

> **A web page where they onboard and input data → it says "we take it from here" → the app does the work → it drafts the reports. That's it.**

1. **Onboard + input data** — one page. Agency name, report destination, and their data (connect an account or drop a CSV). Make-connector-simple: one card per platform, one action per card.
2. **"We take it from here"** — the page hands off. The agency can watch, stop us, or intervene. They never sit there.
3. **The app does the work and drafts the reports** — ingest → deterministic math → anomaly sanity-check → plain-English executive summary → branded report link + ready-to-send client email draft.

No dashboards to learn. No buttons to press monthly (unless they chose manual CSV).

---

## The 3 capabilities (product scope, locked Dec 10)

| Capability | What it means |
|---|---|
| **Executive summaries** | Translate charts into plain-English insights and next steps for the client. A translation, not a data recap. |
| **Anomaly sanity-checks** | Before any link goes out: investigate why CPA spiked or leads dropped. Every alert carries its drivers (which campaigns/channels moved) and a plain-English explanation — or an honest "the data cannot explain this." **Never send a silent anomaly.** |
| **Customizable views** | Date comparisons (vs prior month / prior year / custom — always labeled) and offline-conversion notes explaining what ad platforms missed (phone, walk-in, CRM-closed deals). Set once per client in `report_config`. |

**Not a rule for the product:** "the report must fit in one webpage / no PDF." That constraint governs Arena's chat replies only. The product's output format is unspecified; PDF/print is a future decision, not a ban.

---

## How data gets in — 4 paths, 1 table

All four land in identical `daily_metrics` rows. The report cannot tell them apart.

**V1 ships ONE path only: the Make pull.** The agency's only option is the Make version. Simpler to sell, simpler to build, simpler to support.

| Path | When | How |
|---|---|---|
| **Make pull → HTTP POST** | **V1 — the only option** | **Make handles the OAuth logins we don't want to build.** Make pulls raw metrics from every ad platform (Google Ads, Meta, GA4, GSC, LinkedIn, all of them) and sends one `HTTP POST` to `POST /api/ingest/[platform]` with `{ account_ref, rows[] }`. |
| Live pull (MCC script / service account) | Later, if an agency can't use Make | Documented in `TASK-03-google-ads.md` / `TASK-04-ga4-gsc.md` — do not build now |
| Scheduled export → mailbox | Later differentiator | `TASK-13-email-export.md` — do not build now |
| Manual CSV upload | Later fallback | Do not build now — too many options confuse the sale |

### Make-as-connector model (DECIDED)

> **V1 = Make only. No MCC script, no service accounts, no CSV, no mailbox.** Make is the **OAuth handshake layer only**. It pulls raw metrics and POSTs them to our endpoint. **Our app takes over 100% from there:** save to Supabase (isolated by `agency_id`), run reconciliation math, draft `/r/[token]`, send the "Click to Approve & Send" notification.

- **Endpoint:** `POST /api/ingest/[platform]` — body `{ agency_id, client_id, date_range, metrics[] }`, authenticated with a per-agency ingest token (never an ad-account credential).
- **Our boundary stays ours:** math, reconciliation, security, tenant isolation, white-label reports. Make never sees report content and never computes a KPI.
- **Why this is good:** we skip building 15 OAuth connectors; agencies that already run Make (or we run it on the free tier ~1,000 credits) get Meta/LinkedIn support without API-app approvals.
- **Guardrail:** Make free tier = ~1,000 credits + 2 active scenarios. Fine for a scheduled daily/weekly pull per platform per agency. If an agency outgrows it, they move that platform to live pull or scheduled export — same table, no rework.

---

## The product in one sentence

**They give us data on one page; we hand back finished, reconciled, plain-English reports — drafted, checked, and ready to send.**
