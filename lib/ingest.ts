import { createSupabaseClient } from "@/lib/supabase";

export type IngestAgency = { id: string; slug: string; name: string };

export async function authenticateIngest(request: Request): Promise<IngestAgency | null> {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;
  const supabase = createSupabaseClient();
  const { data, error } = await supabase.from("agencies").select("id, slug, name").eq("ingest_token", token).maybeSingle();
  if (error || !data) return null;
  return data;
}

/**
 * After mapping confirmation, backfill client_id on daily_metrics and campaigns
 * for rows where client_id is null but the client_account now has a confirmed client_id.
 */
export async function backfillClientIds(agencyId: string): Promise<{ dailyMetricsUpdated: number; campaignsUpdated: number }> {
  const supabase = createSupabaseClient();

  // Get all confirmed client_accounts for this agency with a client_id
  const { data: accounts, error: accountsError } = await supabase
    .from("client_accounts")
    .select("id, client_id")
    .eq("agency_id", agencyId)
    .not("client_id", "is", null)
    .eq("confirmed", true);

  if (accountsError || !accounts || accounts.length === 0) {
    return { dailyMetricsUpdated: 0, campaignsUpdated: 0 };
  }

  let dailyMetricsUpdated = 0;
  let campaignsUpdated = 0;

  // For each confirmed account, update daily_metrics where client_id is null
  for (const account of accounts) {
    // Update daily_metrics
    const { count: metricsCount, error: metricsError } = await supabase
      .from("daily_metrics")
      .update({ client_id: account.client_id }, { count: "exact" })
      .eq("agency_id", agencyId)
      .eq("client_account_id", account.id)
      .is("client_id", null);

    if (metricsError) {
      console.error(`Failed to backfill daily_metrics for account ${account.id}:`, metricsError);
    } else if (metricsCount) {
      dailyMetricsUpdated += metricsCount;
    }

    // Update campaigns
    const { count: campaignsCount, error: campaignsError } = await supabase
      .from("campaigns")
      .update({ client_id: account.client_id }, { count: "exact" })
      .eq("agency_id", agencyId)
      .eq("client_account_id", account.id)
      .is("client_id", null);

    if (campaignsError) {
      console.error(`Failed to backfill campaigns for account ${account.id}:`, campaignsError);
    } else if (campaignsCount) {
      campaignsUpdated += campaignsCount;
    }
  }

  return { dailyMetricsUpdated, campaignsUpdated };
}
