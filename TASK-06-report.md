# TASK-06 — Report Renderer + Public Link

**Paste everything between the markers into mindshub cowork.**

=== PASTE INTO MINDSHUB COWORK ===

This block is self-contained. Do not ask for files. Everything you need is below. Build a fresh, clean report — do not copy any old demo design.

=== INLINE SPEC: monthly report (`/api/cron/monthly`, **4th** of month, 09:00 UTC) ===
> **Why the 4th, not the 1st.** GA4 events take up to **72 hours** to process. A report generated on the 1st is missing the last 3 days of the previous month. Google's own guidance for scheduled GA4 emails is to send on the 4th. We report on the 4th and state the data cutoff date in the footer.
> The body must compute the **previous calendar month** correctly regardless of which day it runs.

> **Delivery — DECIDED: the report goes out as a LINK** (Slack and email both carry the same link). The link opens the web report at `/r/[token]`.
> **The report's output format is otherwise UNSPECIFIED — deliberately.** The "must fit in one webpage / no PDF" rule governed our own chat replies, not the product, and is removed from product scope. PDF/print/multi-page: an unmade future decision — not built in V1, **not banned**.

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

=== INLINE SPEC: the LLM layer (`lib/model.ts`) ===
```ts
const MODEL = process.env.REPORT_MODEL ?? 'google/gemini-2.0-flash-exp:free';
// after Client #1 pays: anthropic/claude-sonnet-4  — one-line change, nothing else
```
- OpenRouter `POST https://openrouter.ai/api/v1/chat/completions`.
- Always pass `response_format: {type:'json_object'}`.
- Timeout 45s, one retry, then deterministic fallback.
- Never let the model emit numbers that aren't in the scorecard. Post-process: strip any number in the generated text that does not appear in the scorecard JSON (log what was stripped).
=== END INLINE SPEC ===

Context: we are building "Automated Client Reporting & Executive Ops Desk" for small marketing agencies (10-49 staff, 25-60 clients each). Each of the agency's clients gets one branded monthly report. The agency gets it as a LINK — not a PDF. The report must be readable on a phone, because the agency's client reads it on their phone.

Already built: scaffold, Supabase schema, `lib/supabase.ts`, `lib/auth.ts`, `lib/ingest.ts`, `lib/math.ts` (the scorecard), the ingest routes, `lib/mapping.ts`, `lib/detect.ts`.

TASK 1 — `lib/model.ts`

- OpenRouter `POST https://openrouter.ai/api/v1/chat/completions`.
- Model from `process.env.REPORT_MODEL`, default `google/gemini-2.0-flash-exp:free`. One line changes it later.
- Always pass `response_format: { type: 'json_object' }`.
- Ask for JSON with these keys: `executive_summary` (3-5 sentences — **a translation, not a recap**: what happened, what it means for the client's business, what to do next, for a reader who never looks at charts), `what_won` (array of 2-3 strings), `what_to_watch` (array of 2-3 strings), `next_actions` (array of exactly 3 strings), `client_email_draft` (a short email the agency can forward, plain text, 80-150 words, addressed to the client).
- **The boundary, and this is the most important rule in the whole build:** the prompt contains the scorecard JSON and the instruction *"Use only the numbers in this JSON. If a number you want is not in the JSON, say it is not available. Do not calculate anything."*
- **Post-process:** scan the generated text for any number that does not appear in the scorecard JSON and strip it. Log what was stripped. A model inventing a number is a trust-ending bug.
- Timeout 45 seconds, one retry, then fall back to a deterministic template so a report NEVER fails to generate. The fallback writes decent prose from the scorecard directly.
- The client's `tone` and `contextNotes` go into the prompt — that is how a dental clinic's report reads differently from a DTC brand's.

TASK 2 — `lib/report.tsx`

A React component that renders the whole report from a Scorecard + the client row + the agency row.

`renderReport({ agency, client, scorecard, narrative }): string` — renders to a full HTML string.

Structure, in this order, top to bottom:
1. **Header** — agency logo + agency name, client name, period, "Prepared by [agency name]". Agency brand color as the accent.
2. **Headline KPI** — one big number, its label, and whether it hit the target. Plus 3 supporting KPI tiles.
3. **The reconciliation panel** — THE PRODUCT. Show the gap plainly: each platform's claimed conversions, the GA4-measured number, the absolute gap, the gap percentage, and the plain-English explanation. Style it so it is the most visually prominent block on the page after the headline KPI. If `confidence === 'low'`, show a short honest note that we could not verify the gap.
4. **Executive summary** — the plain-English translation of the charts: what happened, what it means, what to do.
5. **What won** / **What to watch** — two columns.
6. **Next actions** — 3 numbered items.
7. **Channel breakdown table** — by channel group, with spend, clicks, conversions, CPA, ROAS, and the MoM change.
8. **Campaign table** — top 10 by spend, with a status pill per row (good / watch / bad) derived from the deterministic scorecard.
9. **Alerts** — grouped by severity, only if any exist. If none, omit the section entirely.
10. **Footer** — agency name, agency contact email, the report link, the **data cutoff date**, and a line: *"Figures are reconciled across connected sources. Missing sources are noted above."*

Constraints on the report:
- **Must render well on a phone.** Single column at narrow widths. Test at 375px.
- **The output format is not specified — do not invent one.** Build the report as the single HTML page described above. Do not add PDF export, print stylesheets, pagination, tabs, or "click to expand" behaviour unless a later task asks for it. **If you think a different format is better, build the page as specified and note the alternative at the end of your reply.**
- **Customizable views.** Read `report_config` (JSONB on the client row): `compareBasis` = `'prior_month'` (default) | `'prior_year'` | `'custom'` — every comparison in the report uses it and carries its label ("vs February 2026"); `offlineNote` = free text shown in the reconciliation panel explaining conversions ad-platform tracking cannot see (phone bookings, walk-ins, CRM-closed deals). Config-driven — never per-client code.
- Numbers format with the client's currency. Percentages to 1 decimal. Big numbers abbreviated (e.g. `$12.4k`) only when very large.
- **Never show a number the scorecard did not produce.** If a KPI is `null`, show "—" or "Not available", never a zero that reads as a real value. A zero and a missing value must look different.
- **Show the data cutoff date.** Every report must state the newest date the underlying data actually covers, in plain words (e.g. "Figures cover 1–31 March. Latest data: 31 March."). If any source is behind, name which one and how far behind. **Never present stale numbers as current.** This is the most trust-critical line in the renderer.
- Style it to look expensive: generous whitespace, one accent colour, strong type hierarchy. No template-looking default borders-everywhere look.
- Include the missing-data notice when `missingData` is non-empty, right under the header — never hide that we lack a source.

TASK 3 — `GET /r/[token]`

- Public. No login. Look up the report by `public_token` in the `reports` table.
- Serve the stored HTML. If the HTML is missing, render it on the fly from the stored scorecard summary.
- Set `Cache-Control: no-store` on a failed lookup and a normal cache header on success.
- The page must contain NO other client's data, no internal notes, and no agency pricing.
- **The whole response is one HTML document.** No JSON, no partials.

TASK 4 — `POST /api/cron/monthly`

- Runs on the **4th** at 09:00 UTC (not the 1st — GA4 has up to 72 hours of data-processing lag, so a 1st-of-month report would be missing the last 3 days of the previous month). Also expose it as a route so it can be triggered manually for testing (`POST /api/cron/monthly` with the admin secret).
- The body must compute the **previous calendar month** correctly regardless of which day it runs.
- For each active agency, for each active client of that agency: gather the current period + prior period rows, run `lib/math.ts` → scorecard, call `lib/model.ts` → narrative, render with `lib/report.tsx`, store the HTML + summary in `reports`, mint a unique `public_token`, and set `status='ready'`.
- **Reports are per client, not per agency.** One row per `(client_id, period)`.
- Send the agency one email with all their client report links and the client email drafts. **Do not email the client directly** — the agency stays in control of that relationship.
- If the model call fails, the deterministic fallback still produces a report. **Never let a report fail to generate.**

TASK 4b — pre-send sanity check (product scope)

- Before a report link is sent (and before `status='ready'`), review every `critical`/`warning` alert with its `drivers` + `investigation` from the scorecard.
- If a major move (CPA spike, leads drop, spend swing) is explained by the data, the report must state the cause in plain words ("CPA rose 22% — most of it is Campaign X after spend doubled").
- If it is not explained, the report says so plainly ("leads fell 40% and the data we have cannot explain it — worth a human look") and the agency email lists it at the top. **Never send a silent anomaly.**

TASK 5 — `GET /api/reports?agencyId=...`
Lists every report for an agency: client name, period, status, link, created date. Require the admin secret. This is the agency roll-up's data source.

Constraints:
- Money is $0. No paid report library, no PDF library, no charting library. Plain HTML and CSS.
- Tailwind is already set up — use it, or a single inline `<style>` block if that is cleaner for a standalone string. **The report must render correctly as a standalone HTML string**, not only inside the Next app.
- Do not build a dashboard. This is a report page.
- Do not rebuild the old sample report. Design fresh.

When done, print: files created, the route list, and any decision you made that the spec left open.

=== END PASTE ===

---

## Definition of Done

- [ ] `lib/model.ts` strips any number that is not in the scorecard JSON
- [ ] A model failure still produces a report via the deterministic fallback
- [ ] The rendered report contains all 10 sections in order
- [ ] The reconciliation panel is visually prominent
- [ ] A missing KPI renders as "—" or "Not available", visibly different from a real zero
- [ ] The report states its **data cutoff date**, and names any source that is behind
- [ ] `executive_summary` reads as plain-English insight + next step, not a data recap
- [ ] Every critical/warning anomaly in a sent report carries a stated cause or an explicit "cannot explain" note
- [ ] `report_config.compareBasis` changes the comparison and its label; `offlineNote` renders in the reconciliation panel
- [ ] `GET /r/[token]` returns the full report with no login
- [ ] `GET /r/[token]` for a bogus token returns a 404, not a stack trace
- [ ] `POST /api/cron/monthly` creates one report per client, not per agency
- [ ] It renders acceptably at 375px width
- [ ] `npm run build` succeeds
