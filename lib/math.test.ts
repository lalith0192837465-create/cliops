/**
 * lib/math.test.ts - Tests for the universal scorecard engine
 * Run with: npx tsx lib/math.test.ts
 */

import { computeScorecard, type ClientRow, type MetricRow, type PeriodRows } from "./math.ts";

function assertEqual(actual: unknown, expected: unknown, message: string): boolean {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  if (!pass) {
    console.error(`FAIL: ${message}`);
    console.error(`  Expected: ${JSON.stringify(expected)}`);
    console.error(`  Actual:   ${JSON.stringify(actual)}`);
  }
  return pass;
}

function assertNoNaN(obj: unknown, path = ""): boolean {
  const str = JSON.stringify(obj);
  if (str.includes("NaN") || str.includes("Infinity")) {
    console.error(`FAIL: NaN/Infinity found at ${path}`);
    console.error(str);
    return false;
  }
  return true;
}

let allPassed = true;

// ============================================================================
// TEST 1: Zero data everywhere → no NaN, no Infinity, no throw
// ============================================================================
function testZeroData() {
  console.log("\n--- Test 1: Zero data everywhere ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: {},
    currency: "USD",
    tone: "direct",
  };

  const periodRows: PeriodRows = { current: [], prior: [] };
  const result = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  allPassed = assertNoNaN(result, "result") && allPassed;
  allPassed = assertEqual(typeof result, "object", "returns object") && allPassed;
  allPassed = assertEqual(result.kpis.spend, 0, "spend is 0") && allPassed;
  allPassed = assertEqual(result.kpis.roas, 0, "roas is 0 (not NaN)") && allPassed;
  allPassed = assertEqual(result.kpis.cpa, 0, "cpa is 0 (not NaN)") && allPassed;
  allPassed = assertEqual(result.reconciliation.claimedTotal, 0, "claimedTotal is 0") && allPassed;
  allPassed = assertEqual(result.reconciliation.measuredTotal, 0, "measuredTotal is 0") && allPassed;
  allPassed = assertEqual(result.reconciliation.gapAbsolute, 0, "gapAbsolute is 0") && allPassed;
  allPassed = assertEqual(result.reconciliation.gapPercent, 0, "gapPercent is 0 (not NaN)") && allPassed;
  console.log("Test 1 passed");
}

// ============================================================================
// TEST 2: Google Ads (142) + GA4 (74) → claimedTotal=142, measuredTotal=74, gap=68
// ============================================================================
function testReconciliation() {
  console.log("\n--- Test 2: Reconciliation gap ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: {},
    currency: "USD",
    tone: "direct",
  };

  const current: MetricRow[] = [
    // Google Ads: 142 conversions
    { platform: "google_ads", metricDate: "2026-11-01", spend: 10000, impressions: 100000, clicks: 2000, conversions: 142, conversionValue: 50000, sessions: 0, users: 0, revenue: 0 },
    // GA4: 74 conversions (measured)
    { platform: "ga4", metricDate: "2026-11-01", spend: 0, impressions: 0, clicks: 0, conversions: 74, conversionValue: 0, sessions: 5000, users: 4000, revenue: 30000 },
  ];

  const prior: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-10-01", spend: 8000, impressions: 80000, clicks: 1600, conversions: 120, conversionValue: 40000, sessions: 0, users: 0, revenue: 0 },
    { platform: "ga4", metricDate: "2026-10-01", spend: 0, impressions: 0, clicks: 0, conversions: 60, conversionValue: 0, sessions: 4000, users: 3200, revenue: 25000 },
  ];

  const periodRows: PeriodRows = { current, prior };
  const result = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  allPassed = assertNoNaN(result, "result") && allPassed;
  allPassed = assertEqual(result.reconciliation.claimedTotal, 142, "claimedTotal = 142") && allPassed;
  allPassed = assertEqual(result.reconciliation.measuredTotal, 74, "measuredTotal = 74") && allPassed;
  allPassed = assertEqual(result.reconciliation.gapAbsolute, 68, "gapAbsolute = 68") && allPassed;
  const expectedGapPct = (68 / 142) * 100;
  allPassed = assertEqual(Math.round(result.reconciliation.gapPercent! * 100) / 100, Math.round(expectedGapPct * 100) / 100, `gapPercent ≈ ${expectedGapPct.toFixed(4)}`) && allPassed;
  allPassed = assertEqual(result.reconciliation.confidence, "high", "confidence = high") && allPassed;
  console.log("Test 2 passed");
}

// ============================================================================
// TEST 3: Spend of 0 with clicks > 0 → cpc = 0, cpm = 0, no NaN
// ============================================================================
function testZeroSpendWithClicks() {
  console.log("\n--- Test 3: Zero spend with clicks ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: {},
    currency: "USD",
    tone: "direct",
  };

  const current: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-11-01", spend: 0, impressions: 10000, clicks: 100, conversions: 0, conversionValue: 0, sessions: 0, users: 0, revenue: 0 },
  ];

  const prior: MetricRow[] = [];
  const periodRows: PeriodRows = { current, prior };
  const result = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  allPassed = assertNoNaN(result, "result") && allPassed;
  allPassed = assertEqual(result.kpis.cpc, 0, "cpc = 0 (not NaN)") && allPassed;
  allPassed = assertEqual(result.kpis.cpm, 0, "cpm = 0 (not NaN)") && allPassed;
  allPassed = assertEqual(result.kpis.ctr, 1, "ctr = 1% (100/10000 * 100)") && allPassed;
  console.log("Test 3 passed");
}

// ============================================================================
// TEST 4: Prior period all zeros → every deltaPercent is null, not Infinity
// ============================================================================
function testPriorPeriodZeros() {
  console.log("\n--- Test 4: Prior period all zeros ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: {},
    currency: "USD",
    tone: "direct",
  };

  const current: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-11-01", spend: 1000, impressions: 10000, clicks: 100, conversions: 10, conversionValue: 5000, sessions: 0, users: 0, revenue: 0 },
  ];

  const prior: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-10-01", spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0, sessions: 0, users: 0, revenue: 0 },
  ];

  const periodRows: PeriodRows = { current, prior };
  const result = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  allPassed = assertNoNaN(result, "result") && allPassed;
  // All deltaPercent should be null because prior is 0
  for (const t of result.trend) {
    allPassed = assertEqual(t.deltaPercent, null, `${t.metric} deltaPercent is null (not Infinity)`) && allPassed;
  }
  console.log("Test 4 passed");
}

// ============================================================================
// TEST 5: Same input twice → byte-identical output (determinism)
// ============================================================================
function testDeterminism() {
  console.log("\n--- Test 5: Determinism ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: { roas: 4 },
    currency: "USD",
    tone: "direct",
  };

  const current: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-11-01", spend: 1000, impressions: 10000, clicks: 100, conversions: 10, conversionValue: 5000, sessions: 0, users: 0, revenue: 4000 },
    { platform: "ga4", metricDate: "2026-11-01", spend: 0, impressions: 0, clicks: 0, conversions: 8, conversionValue: 0, sessions: 500, users: 400, revenue: 4000 },
  ];

  const prior: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-10-01", spend: 800, impressions: 8000, clicks: 80, conversions: 8, conversionValue: 4000, sessions: 0, users: 0, revenue: 0 },
    { platform: "ga4", metricDate: "2026-10-01", spend: 0, impressions: 0, clicks: 0, conversions: 6, conversionValue: 0, sessions: 400, users: 320, revenue: 3000 },
  ];

  const periodRows: PeriodRows = { current, prior };
  const result1 = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");
  const result2 = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  const json1 = JSON.stringify(result1);
  const json2 = JSON.stringify(result2);
  allPassed = assertEqual(json1, json2, "Byte-identical output on repeated calls") && allPassed;
  console.log("Test 5 passed");
}

// ============================================================================
// TEST 6: Alert rules fire correctly
// ============================================================================
function testAlerts() {
  console.log("\n--- Test 6: Alert rules ---");
  const client: ClientRow = {
    id: "client-1",
    headlineKpi: "auto",
    industry: "ecommerce",
    kpiTargets: { roas: 5, cpa: 50 },
    currency: "USD",
    tone: "direct",
  };

  // Current: spend up, revenue down (spend_up_rev_down)
  const current: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-11-01", spend: 2000, impressions: 20000, clicks: 200, conversions: 10, conversionValue: 5000, sessions: 0, users: 0, revenue: 0, campaignId: "camp-1", campaignName: "Brand" },
    { platform: "ga4", metricDate: "2026-11-01", spend: 0, impressions: 0, clicks: 0, conversions: 8, conversionValue: 0, sessions: 500, users: 400, revenue: 3000 }, // revenue DOWN from 4000
  ];

  // Prior: lower spend, higher revenue
  const prior: MetricRow[] = [
    { platform: "google_ads", metricDate: "2026-10-01", spend: 1000, impressions: 10000, clicks: 100, conversions: 10, conversionValue: 5000, sessions: 0, users: 0, revenue: 0, campaignId: "camp-1", campaignName: "Brand" },
    { platform: "ga4", metricDate: "2026-10-01", spend: 0, impressions: 0, clicks: 0, conversions: 8, conversionValue: 0, sessions: 500, users: 400, revenue: 4000 },
  ];

  const periodRows: PeriodRows = { current, prior };
  const result = computeScorecard(client, periodRows, "2026-11", "2026-10", "October 2026");

  allPassed = assertNoNaN(result, "result") && allPassed;

  // Check spend_up_rev_down alert
  const spendUpRevDown = result.alerts.find(a => a.ruleCode === "spend_up_rev_down");
  allPassed = assertEqual(spendUpRevDown !== undefined, true, "spend_up_rev_down alert fires") && allPassed;
  if (spendUpRevDown) {
    allPassed = assertEqual(spendUpRevDown.severity, "critical", "severity = critical") && allPassed;
  }

  // Check roas_below_target (ROAS = 3000/2000 = 1.5, target = 5)
  const roasAlert = result.alerts.find(a => a.ruleCode === "roas_below_target");
  allPassed = assertEqual(roasAlert !== undefined, true, "roas_below_target alert fires") && allPassed;

  // Check no_data for GA4 (GA4 has data, so no alert)
  const noDataGA4 = result.alerts.find(a => a.ruleCode === "no_data" && a.metric === "ga4_data");
  allPassed = assertEqual(noDataGA4 === undefined, true, "no GA4 data alert does NOT fire when GA4 has data") && allPassed;

  console.log("Test 6 passed");
}

// ============================================================================
// Run all tests
// ============================================================================
testZeroData();
testReconciliation();
testZeroSpendWithClicks();
testPriorPeriodZeros();
testDeterminism();
testAlerts();

console.log("\n" + "=".repeat(50));
if (allPassed) {
  console.log("ALL TESTS PASSED");
  process.exit(0);
} else {
  console.log("SOME TESTS FAILED");
  process.exit(1);
}
