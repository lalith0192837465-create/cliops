const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname, "../lib/math.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const loaded = new Module(path.join(__dirname, "math-under-test.js"), module);
loaded.filename = path.join(__dirname, "math-under-test.js");
loaded.paths = module.paths;
loaded._compile(compiled, loaded.filename);
const { computeScorecard, safeDiv } = loaded.exports;
const client = { id: "client-1", industry: "unknown", headlineKpi: "auto", currency: "USD", kpiTargets: {} };
const input = (overrides = {}) => ({ client, period: "2026-11", priorPeriod: "2026-10", rows: [], priorRows: [], ...overrides });
const finiteTree = (value) => {
  if (typeof value === "number") assert.ok(Number.isFinite(value), `non-finite number: ${value}`);
  else if (Array.isArray(value)) value.forEach(finiteTree);
  else if (value && typeof value === "object") Object.values(value).forEach(finiteTree);
};

assert.equal(safeDiv(1, 0), 0);
assert.equal(safeDiv(Number.NaN, 2), 0);
assert.equal(safeDiv(1, Number.POSITIVE_INFINITY), 0);
console.log("ok safeDiv returns 0 for zero and invalid inputs");

const zero = computeScorecard(input());
finiteTree(zero);
assert.equal(zero.kpis.ctr, 0); assert.equal(zero.kpis.cpc, 0); assert.equal(zero.kpis.cpm, 0);
console.log("ok zero data produces a finite scorecard without throwing");

const pair = computeScorecard(input({ rows: [
  { platform: "google_ads", conversions: 142, conversion_value: 1200, spend: 500 },
  { platform: "ga4", conversions: 74, revenue: 900, sessions: 300 },
] }));
assert.equal(pair.reconciliation.claimedTotal, 142);
assert.equal(pair.reconciliation.measuredTotal, 74);
assert.equal(pair.reconciliation.gapAbsolute, 68);
assert.ok(Math.abs(pair.reconciliation.gapPercent - 0.4788732394366197) < 0.000001);
assert.ok(Math.abs(pair.attributionGap.absolute - 300) < 0.000001);
assert.ok(Math.abs(pair.attributionGap.percentOfGa4Revenue - (300/900*100)) < 0.000001);
console.log("ok reconciliation: 142 claimed, 74 measured, gap 68 (47.8873%)");

const noSpend = computeScorecard(input({ rows: [{ platform: "google_ads", spend: 0, clicks: 12, impressions: 0 }] }));
assert.equal(noSpend.kpis.cpc, 0); assert.equal(noSpend.kpis.cpm, 0); finiteTree(noSpend);
console.log("ok zero spend with clicks gives CPC=0 and CPM=0");

const zeroPrior = computeScorecard(input({ rows: [{ platform: "google_ads", spend: 30, clicks: 5, impressions: 50 }], priorRows: [] }));
assert.ok(zeroPrior.trend.every(t => t.deltaPercent === null));
assert.equal(zeroPrior.trend[0].comparisonPeriod, "2026-10");
console.log("ok zero prior-period denominators produce null trend percentages");

const sample = input({ rows: [{ platform: "google_ads", spend: 40, clicks: 10, impressions: 100, conversions: 2 }, { platform: "ga4", revenue: 80, conversions: 1 }] });
assert.equal(JSON.stringify(computeScorecard(sample)), JSON.stringify(computeScorecard(sample)));
console.log("ok identical inputs produce byte-identical JSON output");

const missing = computeScorecard(input({ client: { ...client, industry: "saas" }, rows: [] }));
assert.equal(missing.kpis.secondaryKpis.find(k => k.key === "netRevenueRetention").value, null);
assert.ok(missing.missingData.some(x => x.includes("netRevenueRetention")));
console.log("ok unsupported KPI is null and named in missingData");
const ecommerce = computeScorecard(input({ client: { ...client, industry: "ecommerce" }, rows: [{ platform: "ga4", conversions: 4, revenue: 1000, new_customers: 2 }, { platform: "google_ads", spend: 250, conversions: 4 }] }));
assert.equal(ecommerce.kpis.newCustomerRate, 50);
assert.equal(ecommerce.kpis.headlineKpi.value, 4);
assert.equal(ecommerce.kpis.secondaryKpis.find(k => k.key === "aov").value, 250);
console.log("ok ecommerce KPI mapping computes ROAS, AOV, and new-customer rate without guessing");
const mixed = computeScorecard(input({ client: { ...client, currency: "USD" }, rows: [{ platform: "google_ads", currency: "EUR", spend: 40, clicks: 2, impressions: 20 }, { platform: "ga4", currency: "EUR", revenue: 99, conversions: 1 }] }));
assert.equal(mixed.kpis.spend, 0); assert.equal(mixed.kpis.ga4Revenue, 0); assert.ok(mixed.missingData.some(x => x.includes("Mixed currencies")));
console.log("ok mixed currencies are flagged and excluded from client-currency monetary totals");
const gapDirection = computeScorecard(input({ rows: [{ platform: "google_ads", conversions: 50, conversion_value: 200 }, { platform: "ga4", conversions: 80, revenue: 300 }] }));
assert.equal(gapDirection.reconciliation.gapAbsolute, -30); assert.ok(!gapDirection.alerts.some(a => a.ruleCode === "reconciliation_gap"));
console.log("ok reconciliation critical alert fires only for platform over-claiming above thresholds");

const ruleInput = input({
 client: { ...client, kpiTargets: { roas: 2 } },
 rows: [
  { platform: "google_ads", date: "2026-11-01", spend: 500, clicks: 100, impressions: 1000, conversions: 20, conversion_value: 500 },
  { platform: "ga4", date: "2026-11-01", revenue: 50, conversions: 0, sessions: 0 },
 ],
 priorRows: [
  { platform: "google_ads", spend: 100, clicks: 100, impressions: 1000, conversions: 100 },
  { platform: "ga4", revenue: 100, conversions: 5, sessions: 20 },
 ],
 campaigns: [{ name: "Quiet campaign", spend: 250, conversions: 0, dailyBudget: 260, budgetConsumedPercent: 96, hourOfDay: 14 }],
 sources: [{ platform: "meta", connected: true, rowsInPeriod: 0, hoursSinceSuccessfulSync: 72 }],
});
const ruleCodes = new Set(computeScorecard(ruleInput).alerts.map(a => a.ruleCode));
for (const expected of ["spend_up_rev_down", "zero_conversions", "cvr_drop", "cpa_spike", "roas_below_target", "budget_exhausted", "reconciliation_gap", "data_stale", "no_data"]) assert.ok(ruleCodes.has(expected), `missing alert ${expected}`);
for (const a of computeScorecard(ruleInput).alerts) { assert.ok(a.investigation); assert.ok(Array.isArray(a.drivers)); }
console.log("ok all nine deterministic alert rules fire on crafted input with drivers/investigation");
console.log("All math tests passed.");
