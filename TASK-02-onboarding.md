# TASK-02 — Onboarding, Clients, Mapping Table

**Paste everything between the markers into mindshub cowork.**

=== PASTE INTO MINDSHUB COWORK ===

This block is self-contained. Do not ask for files. Everything you need is below.

=== INLINE SPEC: mapping signals (use these scores exactly) ===
| Signal | Confidence | Example |
|---|---|---|
| GA4 property domain matches a known client domain | 0.95 | `brightsmiledental.com` → Brightsmile |
| Account name contains a client name from the roster | 0.90 | `Brightsmile - Search` |
| GA4 property name matches account name | 0.85 | both say "Brightsmile" |
| CSV filename / export label | 0.70 | `brightsmile_ads_dec.csv` |
| MCC tree position (client accounts under a named parent) | 0.65 | parent account "Brightsmile" |
| Campaign names repeat the client name | 0.55 | `Brightsmile - Nonbrand` |

Roster arrives as ONE PASTE (spreadsheet column / CSV / Notion table). Fuzzy-match every discovered account against it. Every account gets a proposed client + confidence bar. The agency confirms or corrects in ONE table, ONCE. Unmatched accounts show as "⚠ N accounts unmatched". Once confirmed (`client_accounts.confirmed = true`), the mapping is remembered forever — month 2+ needs zero mapping work.

Differentiation matrix (what the agency sets once vs what we auto-detect):
- AGENCY-LEVEL (set at onboarding): name, logo, brand color, sender name/email, delivery target, reporting day of month, default tone, "Prepared by" footer.
- CLIENT-LEVEL (auto-detected, agency overrides only what a machine can't know): display name, logo (from domain), domain (from GA4 property), industry, currency, timezone, headline KPI + secondary KPI (auto by industry, see TASK-05), benchmark targets (optional), seasonality/context notes (optional), tone override (optional), report title template, channels to display, optional per-client Slack channel.

Industry → KPI (auto by industry, agency can override per client):
| `industry` | Headline KPI | Secondary | Report title |
|---|---|---|---|
| `ecommerce` | ROAS | New customer rate, AOV | "Growth Report" |
| `b2b` | Cost per qualified lead | MQL→SQL rate, pipeline | "Pipeline Report" |
| `local_service` | Cost per booked appointment | Cost per lead, call volume | "Performance Review" |
| `healthcare` | Cost per booked appointment | Cost per lead, new patients | "Performance Review" |
| `saas` | CAC | LTV:CAC, net revenue retention | "Performance Review" |
| `leadgen` | Cost per lead | Lead-to-opportunity rate | "Performance Review" |

Security (non-negotiable): we never ask for an agency or client password, ever. If a client offers, we decline in writing and use the read-only access path instead. Every data source is read-only and revocable. Least privilege: only the exact accounts needed.
=== END INLINE SPEC ===

Context: we are building "Automated Client Reporting & Executive Ops Desk" for small marketing agencies (10-49 staff, 25-60 clients each). One agency is our customer. Each of the agency's clients gets one branded monthly report. We have already built: the project scaffold, the Supabase schema (tasks 1), `lib/supabase.ts`, `lib/auth.ts`, `lib/ingest.ts`.

TASK: Build the onboarding model — agencies create clients, discovered accounts get mapped to clients, and the agency gets one form to confirm the mapping.

Build these API routes:

1. `POST /api/clients` — create a client.
   Body: `{ agencyId, displayName, domain?, industry?, currency?, timezone?, reportTitle?, headlineKpi?, kpiTargets?, contextNotes?, tone?, recipientEmail? }`
   Creates a `clients` row with a slug. Auto-detect anything not supplied using `lib/detect.ts` (below). Returns the full client object.

2. `GET /api/clients?agencyId=...` — list all clients for an agency, with their account counts and last report date. Require admin secret.

3. `PATCH /api/clients/[id]` — update any client field. Used by the mapping table when the agency renames or re-assigns. Require admin secret.

4. `POST /api/clients/[id]/roster` — the agency pastes their client list once (a newline-separated string or an array of strings). Store it. This is the roster used for fuzzy matching. Return `{ matched: number, unmatched: number }`.

5. `POST /api/mapping/match` — run the matcher.
   Body: `{ agencyId }`
   For every `client_accounts` row for that agency that is NOT yet confirmed, try to match it to a `clients` row. Write `client_id`, `match_confidence` (0..1), and `match_reason` onto the account row. Do NOT confirm anything — the agency confirms.
   Return the full proposed mapping.

6. `POST /api/mapping/confirm` — body: `{ agencyId, assignments: [{ accountId, clientId | null }] }`. Apply them. Set `client_accounts.confirmed = true` and set `client_accounts.client_name` to the client's display name. `clientId: null` means "unassigned" — leave it unconfirmed so it shows up in the unmatched list again next month.
   Also set `client_accounts.client_name` to the client's display name on confirm.

Now `lib/mapping.ts` — the matcher. Signals, strongest first. Return a confidence score and a human-readable reason:

| Signal | Confidence | Reason string |
|---|---|---|
| GA4 property domain matches a client's `domain` | 0.95 | `matched on GA4 domain` |
| Account name contains a client display name from the roster | 0.90 | `matched on account name` |
| GA4 property name matches a Google Ads account name (same client, fuzzy) | 0.85 | `matched GA4 to Ads by name` |
| CSV filename or source label contains a client name | 0.70 | `matched on export filename` |
| MCC tree / account structure grouping | 0.65 | `matched on MCC structure` |
| Campaign names inside the account repeat a client name | 0.55 | `matched on campaign name` |

Rules:
- Normalise before comparing: lowercase, strip punctuation, collapse whitespace, strip common noise words (`google`, `ads`, `ga4`, `analytics`, `search`, `brand`, `non-brand`, `client`, `account`, `cc`, `pvt`, `ltd`, `inc`).
- Fuzzy match with a simple token-overlap + Levenshtein-ratio blend. Do NOT add a dependency — implement a ~30 line Levenshtein function.
- A client is a strong anchor only if it wins by a clear margin over the runner-up. If two clients are within 0.05 confidence of each other, do NOT auto-assign — mark it low confidence and leave it for the agency.
- Accounts with no match get `client_id = null`, `match_confidence = 0`, reason `no match`.
- **Never confirm automatically.** The agency confirms. That is the whole trust model.

Now `lib/detect.ts` — auto-detection from a client domain:
- `industry`: infer from the domain and the site's homepage. Fetch the homepage (10s timeout, follow redirects, set a normal browser User-Agent). Look for signals in the page title, meta description, and body text: ecommerce signals (`cart`, `shop`, `add to cart`, `checkout`, `product`, `shipping`), b2b (`request a demo`, `contact sales`, `enterprise`, `case study`, `pricing`), healthcare (`appointment`, `clinic`, `patient`, `dentist`, `doctor`, `schedule`), local service (`call us`, `book now`, `our services`, `locations`, `get a quote`), saas (`sign up`, `log in`, `dashboard`, `free trial`, `subscription`). Map to `ecommerce | b2b | healthcare | local_service | saas | leadgen | unknown`.
- `currency`: from the site's currency symbols or `og:price:currency` / schema.org JSON-LD `priceCurrency`. Default `USD`.
- `timezone`: from the site's contact address or `openingHours` / JSON-LD. Default `UTC`.
- `logo_url`: look for `rel="icon"` or `apple-touch-icon` on the site, resolve to an absolute URL. Also try the domain root `/favicon.ico`.
- `brand_color`: from the site's most prominent CSS colour in the header/nav, or from the logo's dominant colour. If the logo is an SVG, parse `fill="#xxxxxx"`. Fall back to a fixed default per industry.
- `report_title` and `headline_kpi`: choose from the industry using the table in `specs/multi-client-report-design.md` section 7.

Everything must degrade gracefully — a site that times out, blocks the fetch, or returns HTML with no signals must still produce a client row with sensible defaults. **Never throw.** Never let a slow site block a request: hard timeout, and catch everything.

Constraints:
- Money is $0. No paid APIs for detection. `fetch` only.
- Set a real User-Agent. Handle non-200 responses. Handle a 5-second connect timeout and a 10-second total timeout.
- Never hardcode a client name anywhere in logic. Everything goes through the `clients` table.
- Do not build a UI for this task. API + lib only. The UI is TASK-07's job.
- Do not create PDF export or a dashboard.

When done, print: files created, the exact list of API routes, and any decision you made that the spec left open.

=== END PASTE ===

---

## Definition of Done

- [ ] `POST /api/clients` creates a client and auto-detects industry/currency/logo when given a domain
- [ ] `POST /api/clients/[id]/roster` stores a pasted client list
- [ ] `POST /api/mapping/match` returns a proposed mapping with confidence + reason for every unconfirmed account
- [ ] A high-confidence match (≥0.85) lands on the right client for a realistic test
- [ ] Nothing is auto-confirmed — `confirmed` is still false after matching
- [ ] `POST /api/mapping/confirm` applies assignments and sets `client_name`
- [ ] A dead/blocked URL does not throw — it returns defaults
- [ ] `npm run build` succeeds
