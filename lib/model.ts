import type { Scorecard } from "@/lib/math";

const MODEL = process.env.REPORT_MODEL ?? "google/gemini-2.0-flash-exp:free";
export type Narrative = { executive_summary: string; what_won: string[]; what_to_watch: string[]; next_actions: [string, string, string]; client_email_draft: string };
type NarrativeContext = { clientName: string; tone?: string | null; contextNotes?: string | null };

function safeText(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}
function stringList(value: unknown, count: number, fallback: string[]): string[] {
  const items = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string" && !!x.trim()).map(x => x.trim()) : [];
  return (items.length ? items : fallback).slice(0, count);
}
function allowedNumbers(scorecardJson: string): Set<string> {
  const allowed = new Set<string>();
  for (const match of scorecardJson.matchAll(/-?\d+(?:[.,]\d+)?/g)) allowed.add(match[0].replace(/,/g, ""));
  return allowed;
}
function cleanNumbers(text: string, allowed: Set<string>): string {
  return text.replace(/(?<![\p{L}])[-+]?\d[\d,]*(?:\.\d+)?%?(?![\p{L}])/gu, token => {
    const normalized = token.replace(/^[+-]/, "").replace(/%$/, "").replace(/,/g, "");
    if (allowed.has(normalized)) return token;
    console.warn("Removed unsupported model-generated number:", token);
    return "the reported";
  }).replace(/\s+([,.!?])/g, "$1").replace(/\s{2,}/g, " ");
}
function fallbackNarrative(scorecard: Scorecard, context: NarrativeContext): Narrative {
  const k = scorecard.kpis; const currency = scorecard.currency;
  const headline = k.headlineKpi.value === null ? `${k.headlineKpi.key} is not available` : `${k.headlineKpi.key} is ${k.headlineKpi.value} ${k.headlineKpi.unit}`;
  const revenueChange = scorecard.efficiency.revenueChangePercent;
  const spendChange = scorecard.efficiency.spendChangePercent;
  const business = revenueChange === null ? "Revenue comparison is not available." : `GA4 revenue ${revenueChange > 0 ? "increased" : revenueChange < 0 ? "decreased" : "was unchanged"} ${Math.abs(revenueChange).toFixed(1)}% versus ${scorecard.comparisonLabel ?? scorecard.priorPeriod}.`;
  const spendLine = spendChange === null ? "Spend comparison is not available." : `Spend changed ${spendChange > 0 ? "up" : spendChange < 0 ? "down" : "by"} ${Math.abs(spendChange).toFixed(1)}%.`;
  const alertLine = scorecard.alerts.length ? scorecard.alerts.map(a => `${a.message} ${a.investigation || "The data cannot explain this."}`).join(" ") : "No deterministic anomalies were detected in the available data.";
  const summary = `${context.clientName}: the headline result is ${headline}. ${business} ${spendLine} ${alertLine} Review the actions below and confirm tracking or campaign changes before adjusting investment.`;
  const wins = scorecard.efficiency.topPerformers.length ? scorecard.efficiency.topPerformers.slice(0, 2).map(c => `${c.name} delivered ${c.conversions} conversions on ${currency} ${c.spend.toFixed(2)} spend.`) : ["Campaign-level performance detail is not available.", scorecard.reconciliation.explanation];
  const watch = scorecard.alerts.length ? scorecard.alerts.slice(0, 2).map(a => `${a.message} ${a.investigation || "The data cannot explain this."}`) : [scorecard.missingData[0] ?? "Continue monitoring performance and source coverage.", scorecard.reconciliation.explanation];
  const actions: [string, string, string] = ["Review the reconciliation gap and confirm the conversion definition used for decisions.", "Check the largest campaign drivers and validate any tracking changes.", "Use the next reporting period to compare outcomes on the same measurement basis."];
  const email = `Hello ${context.clientName},\n\nHere is your ${scorecard.period} performance report. ${summary}\n\nThe report compares connected advertising claims with GA4-measured outcomes and notes where source data is missing. Please review the linked report and let us know if there were business changes or offline outcomes we should include in the interpretation.\n\nBest,\nYour agency team`;
  return { executive_summary: summary, what_won: wins, what_to_watch: watch, next_actions: actions, client_email_draft: email };
}
function validate(raw: unknown, fallback: Narrative): Narrative {
  if (!raw || typeof raw !== "object") return fallback;
  const v = raw as Record<string, unknown>;
  const actions = stringList(v.next_actions, 3, fallback.next_actions);
  while (actions.length < 3) actions.push(fallback.next_actions[actions.length]);
  return { executive_summary: safeText(v.executive_summary, fallback.executive_summary), what_won: stringList(v.what_won, 3, fallback.what_won), what_to_watch: stringList(v.what_to_watch, 3, fallback.what_to_watch), next_actions: actions.slice(0, 3) as [string, string, string], client_email_draft: safeText(v.client_email_draft, fallback.client_email_draft) };
}
export async function generateNarrative(scorecard: Scorecard, context: NarrativeContext): Promise<Narrative> {
  const scorecardJson = JSON.stringify(scorecard);
  const fallback = fallbackNarrative(scorecard, context);
  const prompt = `Write the requested client-report prose in JSON. Use a ${context.tone || "direct"} tone. Client context: ${context.contextNotes || "No additional context provided."}\nUse only these numbers in this JSON. If a number you want is not in the JSON, say it is not available. Do not calculate anything.\nReturn keys: executive_summary (3-5 sentences: translate what happened, business meaning, next step), what_won (2-3 strings), what_to_watch (2-3 strings), next_actions (exactly 3 strings), client_email_draft (plain text addressed to client, 80-150 words).\nSCORECARD JSON:\n${scorecardJson}`;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return fallback;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", signal: controller.signal, headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: MODEL, response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] }) });
      if (!response.ok) throw new Error(`OpenRouter returned ${response.status}`);
      const payload = await response.json(); const content = payload?.choices?.[0]?.message?.content;
      const parsed = JSON.parse(typeof content === "string" ? content : "{}");
      const narrative = validate(parsed, fallback); const allowed = allowedNumbers(scorecardJson);
      return { executive_summary: cleanNumbers(narrative.executive_summary, allowed), what_won: narrative.what_won.map(x => cleanNumbers(x, allowed)), what_to_watch: narrative.what_to_watch.map(x => cleanNumbers(x, allowed)), next_actions: narrative.next_actions.map(x => cleanNumbers(x, allowed)) as [string,string,string], client_email_draft: cleanNumbers(narrative.client_email_draft, allowed) };
    } catch (error) { if (attempt === 1) console.error("Narrative generation failed; using deterministic fallback", error); }
    finally { clearTimeout(timer); }
  }
  return fallback;
}
