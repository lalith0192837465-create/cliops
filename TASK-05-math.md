# TASK-05 — The Math Engine (most important task)

**Paste everything between the markers into mindshub cowork.**

=== PASTE INTO MINDSHUB COWORK ===

This block is self-contained. Do not ask for files. Everything you need is below.

=== INLINE SPEC: what `lib/math.ts` computes (per client) ===
- Spend, clicks, impressions, CTR, CPC
- Conversions, CPA, ROAS = revenue ÷ spend (revenue from **GA4**, never from the ad platform)
- MoM % change for every KPI (handle divide-by-zero → null, not 0)
- **Attribution gap:** (platform-reported conversion value − GA4 actual revenue) and as % of GA4 revenue
- Pacing: days elapsed vs days in month, expected spend vs actual
- 14-day rolling averages for every metric
- Wasted-spend estimate: spend on campaigns with 0 conversions
- Trend flags: spend up but revenue down, spend down but revenue up, CTR drop, CVR spike

The LLM never computes. It receives the finished scorecard JSON and writes sentences.

=== INLINE SPEC: alert rules (`lib/alerts.ts`) ===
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

Every anomaly must also carry deterministic **drivers** (top campaigns/channels that caused the move, by how much) plus a plain-English `investigation` line — or an explicit "the data cannot explain this". A bare spike with no attempted explanation is a bug. This is the input to the pre-send sanity check (TASK-06).

=== INLINE SPEC: industry → KPI (auto by industry, agency can override) ===
| `industry` | Headline KPI | Secondary | Report title |
|---|---|---|---|
| `ecommerce` | ROAS | New customer rate, AOV | "Growth Report" |
| `b2b` | Cost per qualified lead | MQL→SQL rate, pipeline | "Pipeline Report" |
| `local_service` | Cost per booked appointment | Cost per lead, call volume | "Performance Review" |
| `healthcare` | Cost per booked appointment | Cost per lead, new patients | "Performance Review" |
| `saas` | CAC | LTV:CAC, net revenue retention | "Performance Review" |
| `leadgen` | Cost per lead | Lead-to-opportunity rate | "Performance Review" |
=== END INLINE SPEC ===

Context: we are building "Automated Client Reporting & Executive Ops Desk" for small marketing agencies (10-49 staff, 25-60 clients each). THE CORE DIFFERENTIATION IS THIS TASK. Every platform claims a different conversion count. Google Ads says 142 conversions, Meta says 96, GA4 says 74. The client gets one trusted number plus an explanation of the gap. **The model never computes anything. This file computes everything, deterministically. The AI only writes prose about numbers this file produced.**

Already built: scaffold, Supabase schema, `lib/supabase.ts`, `lib/auth.ts`, `lib/ingest.ts`, the Google Ads ingest, the GA4 + GSC ingest, `lib/mapping.ts`, `lib/detect.ts`.

TASK: write `lib/math.ts`.

PART A — the universal scorecard

`computeScorecard(input): Scorecard`

Input: a client's rows across platforms for the current period, plus the same rows for the previous period, plus the client's row (`headlineKpi`, `industry`, `kpiTargets`, `currency`, `tone`).

Output shape (TypeScript interface — export it):
```ts
interface Scorecard {
  clientId: string;
  period: string;              // 'YYYY-MM'
  currency: string;
  priorPeriod: string; comparisonLabel?: string;   // 'February 2026' or 'February 2025' — shown next to every comparison

  // headline + supporting KPIs, all pre-computed for every possible metric
  kpis: {
    spend, impressions, clicks, platformConversions, platformValue,
    ga4Conversions, ga4Revenue, sessions, users,
    ctr, cpc, cpm, cpa, cpl, roas, aov, newCustomerRate,
    headlineKpi: { key: string; value: number; unit: string; target?: number; meetsTarget?: boolean },
    secondaryKpis: Array<{ key: string; label: string; value: number; unit: string; target?: number; meetsTarget?: boolean }>
  };

  // THE PRODUCT — cross-platform reconciliation
  reconciliation: {
    bySource: Array<{ platform: string; conversions: number; value: number; share: number }>;
    claimedTotal: number;      // sum of every platform's claimed conversions
    measuredTotal: number;     // GA4-recorded conversions (the trusted number)
    gapAbsolute: number;       // claimedTotal - measuredTotal
    gapPercent: number;        // gapAbsolute / claimedTotal
    overclaimers: Array<{ platform: string; conversions: number; overclaim: number; overclaimPercent: number }>;
    underclaimers: Array<{ platform: string; conversions: number; underclaim: number; underclaimPercent: number }>;
    confidence: 'high' | 'medium' | 'low';
    explanation: string;       // deterministic, factual, no AI
  };

  // trend vs prior period
  trend: Array<{ metric: string; label: string; current: number; prior: number; delta: number; deltaPercent: number | null; direction: 'up' | 'down' | 'flat' }>;

  // waste / efficiency
  efficiency: {
    spendChangePercent: number | null;
    revenueChangePercent: number | null;
    wastedSpendEstimate: number;      // spend on campaigns with 0 conversions, or spend beyond a CPA ceiling
    zeroConversionSpend: number;
    topPerformers: Array<{ name: string; spend: number; conversions: number; roas: number; cpa: number }>;
    bottomPerformers: Array<{ name: string; spend: number; conversions: number; roas: number; cpa: number }>;
  };

  // alerts, deterministic — every anomaly carries its WHY (input to the pre-send sanity check)
  // each alert: drivers = top 1-3 campaigns/channels that caused the move; investigation = plain-English cause from the data, or "the data cannot explain this" — never omitted
  alerts: Array<{ ruleCode: string; severity: 'critical' | 'warning' | 'info'; message: string; metric?: string; value?: number }>;

  // everything the AI is allowed to mention
  notes: string[];
  missingData: string[];       // e.g. 'no Meta data connected', 'GA4 not connected'
}
```

Hard rules for this file:
- **Pure functions. No database access, no fetch, no `Date.now()` inside the math.** The period and the prior period are passed in. This makes every number reproducible and testable. This matters more than anything else in the codebase.
- **Never divide by zero.** Every ratio returns 0 when the denominator is 0.
- **Never emit `NaN` or `Infinity`.** Write a `safeDiv(a, b)` helper that returns 0 for a zero/invalid denominator. Assert it in a test.
- **Investigate before you alert.** Every anomaly decomposes into `drivers` (which campaigns/channels moved the metric, by how much) plus an `investigation` line. A bare spike with no attempted explanation is a bug.
- **Comparison windows are inputs, not hard-coded.** The caller passes the comparison period (prior month default; prior year or custom supported) and its label.
- Every monetary figure keeps its currency. Never mix currencies — if a client has rows in two currencies, flag it in `missingData` and use the client's currency for totals.
- `reconciliation.confidence`: `high` when GA4 data exists AND at least one ad platform exists; `medium` when only ad platforms exist (no measured side, so the gap is reported as `null`); `low` when neither exists.
- `reconciliation.explanation` must be built from template strings, not AI. Example: *"Google Ads reported 142 conversions but GA4 recorded 74 — a gap of 68 (47.9%). GA4 is the only source that measures what actually happened on the site."*
- `notes` and `missingData` are factual statements. No opinions.

PART B — the headline KPI selection

Use `specs/multi-client-report-design.md` section 7 (also inlined in this block above). The client's `headlineKpi` chooses which metric is the headline. `auto` means: derive it from `industry`.

| Industry | Headline | Secondary |
|---|---|---|
| ecommerce | roas | aov, newCustomerRate |
| b2b | cpl | leadToOpportunityRate |
| local_service | costPerBookedAppointment | cpl, callVolume |
| healthcare | costPerBookedAppointment | cpl, newPatients |
| saas | cac | ltvCacRatio, netRevenueRetention |
| leadgen | cpl | leadToOpportunityRate |
| unknown | cpa | ctr, cpc |

Every one of these must be computable from the fields available. Where a metric needs a field we do not have (e.g. `callVolume`, `newPatients`, `leadToOpportunityRate`, `netRevenueRetention`), compute it as `null` and list the missing input in `missingData` — **never fabricate it.** A missing KPI must be reported as missing, not guessed.

PART C — the deterministic alert rules

Implement at least these, with these exact `ruleCode`s:
- `spend_up_rev_down` — critical. Spend up MoM while GA4 revenue down MoM.
- `zero_conversions` — critical. A campaign with meaningful spend (over a configurable floor, default: 20x the client's target CPA, or $100 if no target) and zero conversions.
- `cvr_drop` — warning. Conversion rate down more than 50% vs prior period.
- `cpa_spike` — warning. CPA up more than 50% vs prior period.
- `roas_below_target` — warning. ROAS under the client's target.
- `budget_exhausted` — info. A campaign with a daily budget that consumed more than 90% of it before 4pm.
- `reconciliation_gap` — critical when gap percent > 30 and absolute gap > 10. This one must name the over-claiming platform.
- `data_stale` — warning. A source with no successful sync in over 48 hours.
- `no_data` — critical. A connected source that returned zero rows for the whole period.

Each alert message is a plain-English sentence with the actual numbers in it. No AI.

PART D — a test file

Write `lib/math.test.ts` (or `__tests__/math.test.ts`) using `node:test` or `vitest` — pick whichever installs with the least friction, or write a plain script `scripts/test-math.ts` that asserts and prints failures. At minimum test:
1. Zero data everywhere → no `NaN`, no `Infinity`, no throw.
2. A Google Ads row (142 conversions) + a GA4 row (74 conversions) → `claimedTotal = 142`, `measuredTotal = 74`, `gapAbsolute = 68`, `gapPercent ≈ 0.4789`.
3. A spend of 0 with clicks > 0 → `cpc = 0`, `cpm = 0`, no `NaN`.
4. Prior period of all zeros → every `deltaPercent` is `null`, not `Infinity`.
5. Same input twice → byte-identical output (proves determinism).

Run the tests. They must pass. **Report the actual test output in your reply.** Do not claim they pass without running them.

Constraints:
- Money is $0. No paid libraries. A test runner is fine if it is free (vitest is free).
- **No AI call anywhere in this file.** The model is not allowed to produce or alter a number. Ever.
- No database access and no network calls in `lib/math.ts`.
- The file must be readable by a person who has never seen the codebase. Add a header comment explaining the reconciliation idea in plain English.

When done, print: the file path, the exported function signatures, the test output, and any decision you made that the spec left open.

=== END PASTE ===

---

## Definition of Done

- [ ] `lib/math.ts` exports `computeScorecard` and is pure (no db, no fetch, no `Date.now()`)
- [ ] No `NaN` or `Infinity` in any output path — `safeDiv` used everywhere
- [ ] The reconciliation gap computes correctly for the 142/74 test case
- [ ] A missing KPI (e.g. `netRevenueRetention`) comes back `null` with a `missingData` entry, never a guess
- [ ] All 9 alert rules fire on crafted inputs
- [ ] `lib/math.ts` contains zero AI/model calls
- [ ] Tests exist, run, and pass — actual output pasted in the reply
- [ ] `npm run build` succeeds
