import { isAdminSecret } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";

type Context = { params: Promise<{ token: string }> };
type Relation = Record<string, unknown> | Array<Record<string, unknown>> | null;
type ReportRow = { id: string; status: string; public_token: string; period: string; agency_id: string; client: Relation; agency: Relation };
function first(value: Relation): Record<string, unknown> | null { return Array.isArray(value) ? value[0] ?? null : value; }
function string(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }
function validEmail(value: string | null): value is string { return !!value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

export async function POST(request: Request, context: Context): Promise<Response> {
  if (!isAdminSecret(request.headers.get("x-admin-secret"))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return Response.json({ error: "Report not found" }, { status: 404 });
  try {
    const db = createSupabaseClient();
    const { data, error } = await db.from("reports").select("id,status,public_token,period,agency_id,client:clients!inner(id,agency_id,recipient_email,display_name),agency:agencies!inner(id,report_delivery_pref,delivery_target,name)").eq("public_token", token).maybeSingle();
    if (error || !data) return Response.json({ error: "Report not found" }, { status: 404 });
    const report = data as unknown as ReportRow;
    if (report.status !== "ready") return Response.json({ error: "Report is not ready for approval" }, { status: 409 });
    const client = first(report.client), agency = first(report.agency);
    if (!client || !agency || client.agency_id !== report.agency_id || agency.id !== report.agency_id) return Response.json({ error: "Report recipient configuration is missing" }, { status: 409 });
    const preference = agency.report_delivery_pref === "agency" ? "agency" : agency.report_delivery_pref === "client" ? "client" : null;
    if (!preference) return Response.json({ error: "Invalid report delivery preference" }, { status: 409 });
    const recipient = preference === "client" ? string(client.recipient_email) : string(agency.delivery_target);
    if (!validEmail(recipient)) return Response.json({ error: `A valid ${preference} recipient email is required` }, { status: 422 });
    const host = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").replace(/\/$/, "");
    if (!host) return Response.json({ error: "APP_URL is not configured" }, { status: 503 });
    const reportUrl = `${host}/r/${encodeURIComponent(token)}`;
    const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
    if (!apiKey) console.warn(`Report ${report.id} approved, but RESEND_API_KEY is missing; skipped email to ${recipient}.`);
    else if (!from) console.warn(`Report ${report.id} approved, but RESEND_FROM_EMAIL is missing; skipped email to ${recipient}.`);
    else {
      const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ from, to: [recipient], subject: `${string(agency.name) ?? "Agency"}: ${string(client.display_name) ?? "Client"} report for ${report.period}`, text: `Your report is ready: ${reportUrl}` }), signal: AbortSignal.timeout(15000) });
      if (!response.ok) { console.error(`Resend failed for report ${report.id}: HTTP ${response.status}`); return Response.json({ error: "Report email delivery failed" }, { status: 502 }); }
    }
    const { error: updateError } = await db.from("reports").update({ status: "sent" }).eq("id", report.id).eq("agency_id", report.agency_id).eq("status", "ready");
    if (updateError) { console.error(`Could not mark report ${report.id} sent: ${updateError.message}`); return Response.json({ error: "Could not update report status" }, { status: 500 }); }
    return Response.json({ sentTo: preference, email: recipient });
  } catch (error) {
    console.error("Report approval failed", error);
    return Response.json({ error: "Report approval failed" }, { status: 500 });
  }
}
