import { requireAdmin } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";

type RouteContext = { params: Promise<{ agencyId: string }> };

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const unauthorized = await requireAdmin(request);
  if (unauthorized) return unauthorized;
  const { agencyId } = await context.params;
  const supabase = createSupabaseClient();
  
  const [agencyResult, sourcesResult, clientsResult, accountsResult, metricsResult, ingestLogResult] = await Promise.all([
    supabase.from("agencies").select("*").eq("id", agencyId).maybeSingle(),
    supabase.from("sources").select("*").eq("agency_id", agencyId),
    supabase.from("clients").select("*").eq("agency_id", agencyId),
    supabase.from("client_accounts").select("*").eq("agency_id", agencyId),
    supabase.from("daily_metrics").select("agency_id, client_account_id, metric_date, platform").eq("agency_id", agencyId),
    supabase.from("ingest_log").select("agency_id, platform, account_ref, row_count, status, created_at").eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(100),
  ]);
  
  if (agencyResult.error || sourcesResult.error || clientsResult.error || accountsResult.error || metricsResult.error || ingestLogResult.error) {
    return Response.json({ error: "Could not load agency status" }, { status: 500 });
  }
  if (!agencyResult.data) return Response.json({ error: "Agency not found" }, { status: 404 });
  
  // Compute per-account stats
  const accounts = accountsResult.data || [];
  const metrics = metricsResult.data || [];
  const ingestLogs = ingestLogResult.data || [];
  
  // Group metrics by client_account_id and platform
  const metricsByAccount = new Map<string, { platform: string; dates: Date[]; rowCount: number }>();
  for (const m of metrics) {
    const key = m.client_account_id;
    if (!metricsByAccount.has(key)) {
      metricsByAccount.set(key, { platform: m.platform, dates: [], rowCount: 0 });
    }
    const entry = metricsByAccount.get(key)!;
    entry.dates.push(new Date(m.metric_date));
    entry.rowCount++;
  }
  
  // Get latest ingest per account from ingest_log
  const latestIngestByAccount = new Map<string, { last_ingest_at: string; rows_this_month: number }>();
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  
  for (const log of ingestLogs) {
    const key = `${log.platform}_${log.account_ref}`;
    if (!latestIngestByAccount.has(key)) {
      latestIngestByAccount.set(key, { last_ingest_at: log.created_at, rows_this_month: 0 });
    }
    const logDate = new Date(log.created_at);
    if (logDate >= startOfMonth) {
      latestIngestByAccount.get(key)!.rows_this_month += log.row_count;
    }
  }
  
  // Compute overall data_fresh_through
  let dataFreshThrough: string | null = null;
  if (metrics.length > 0) {
    const maxDate = metrics.reduce((max, m) => {
      const d = new Date(m.metric_date);
      return d > max ? d : max;
    }, new Date(0));
    dataFreshThrough = maxDate.toISOString().split("T")[0];
  }
  
  // Enrich accounts with computed fields
  const enrichedAccounts = accounts.map((acc) => {
    const metricsKey = acc.id;
    const metricsInfo = metricsByAccount.get(metricsKey);
    const logKey = `${acc.platform}_${acc.external_id}`;
    const logInfo = latestIngestByAccount.get(logKey);
    
    return {
      ...acc,
      last_ingest_at: logInfo?.last_ingest_at || null,
      rows_this_month: logInfo?.rows_this_month || 0,
      account_status: acc.confirmed ? "mapped" : "unmapped",
      quarantine_count: 0, // Could be computed from alerts or validation failures
      metric_dates_count: metricsInfo?.dates.length || 0,
      latest_metric_date: metricsInfo?.dates.length ? Math.max(...metricsInfo.dates.map(d => d.getTime())) : null,
    };
  });
  
  return Response.json({ 
    agency: agencyResult.data, 
    sources: sourcesResult.data, 
    clients: clientsResult.data, 
    accounts: enrichedAccounts,
    data_fresh_through: dataFreshThrough,
  });
}
