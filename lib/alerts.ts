import { createHash } from "node:crypto";
import type { Scorecard } from "@/lib/math";
import { createSupabaseClient } from "@/lib/supabase";

export type AlertSeverity = "critical" | "warning" | "info";
export type PersistAlertInput = { agencyId: string; clientId: string; clientAccountId?: string | null; period: string; scorecard: Scorecard };
export type StoredAlert = { id: number; agency_id: string; client_id: string; client_account_id: string | null; period: string; rule_code: string; severity: AlertSeverity; message: string; drivers: unknown; investigation: string; dedupe_key: string; created_at: string; sent_at: string | null; acknowledged_at: string | null };

export function alertDedupeKey(agencyId: string, clientId: string, ruleCode: string, period: string, subject: string): string {
  return createHash("sha256").update([agencyId, clientId, ruleCode, period, subject].join("\u001f")).digest("hex");
}

type PersistResult = { inserted: number; rows: StoredAlert[] };

export async function persistScorecardAlertsWithStatus(input: PersistAlertInput): Promise<PersistResult> {
  const db = createSupabaseClient();
  const rows = input.scorecard.alerts.map((alert) => ({
    agency_id: input.agencyId, client_id: input.clientId, client_account_id: input.clientAccountId ?? null,
    period: input.period, rule_code: alert.ruleCode, severity: alert.severity, message: alert.message,
    drivers: alert.drivers, investigation: alert.investigation,
    dedupe_key: alertDedupeKey(input.agencyId, input.clientId, alert.ruleCode, input.period, alert.metric?.trim() || "portfolio"),
  }));
  let inserted = 0;
  if (rows.length) {
    const { data: created, error } = await db.from("alerts").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(`Could not persist alerts: ${error.message}`);
    inserted = created?.length ?? 0;
  }
  const rowsPending: StoredAlert[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from("alerts").select("*").eq("agency_id", input.agencyId).eq("client_id", input.clientId).eq("period", input.period).is("sent_at", null).is("acknowledged_at", null).order("created_at", { ascending: true }).range(offset, offset + 999);
    if (error) throw new Error(`Could not load pending alerts: ${error.message}`);
    const page = (data ?? []) as StoredAlert[];
    rowsPending.push(...page);
    if (page.length < 1000) break;
  }
  return { inserted, rows: rowsPending };
}

export async function persistScorecardAlerts(input: PersistAlertInput): Promise<StoredAlert[]> {
  return (await persistScorecardAlertsWithStatus(input)).rows;
}

export async function acknowledgeAlert(agencyId: string, alertId: number): Promise<boolean> {
  const db = createSupabaseClient();
  const { data, error } = await db.from("alerts").update({ acknowledged_at: new Date().toISOString() }).eq("agency_id", agencyId).eq("id", alertId).is("acknowledged_at", null).select("id").maybeSingle();
  if (error) throw new Error(`Could not acknowledge alert: ${error.message}`);
  return !!data;
}
