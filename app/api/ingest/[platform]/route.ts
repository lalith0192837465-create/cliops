import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase";
import { authenticateIngest } from "@/lib/ingest";

const VALID_PLATFORMS = new Set([
  "google_ads", "meta", "ga4", "gsc", "linkedin", "microsoft", "tiktok", "amazon", "other"
]);

const rowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  campaign_id: z.string().optional().nullable(),
  campaign_name: z.string().optional().nullable(),
  spend: z.number().nonnegative().optional().nullable(),
  impressions: z.number().int().nonnegative().optional().nullable(),
  clicks: z.number().int().nonnegative().optional().nullable(),
  conversions: z.number().nonnegative().optional().nullable(),
  conversion_value: z.number().nonnegative().optional().nullable(),
  sessions: z.number().int().nonnegative().optional().nullable(),
  users: z.number().int().nonnegative().optional().nullable(),
  revenue: z.number().nonnegative().optional().nullable(),
});

const bodySchema = z.object({
  account_ref: z.string().trim().min(1).max(200),
  rows: z.array(rowSchema).max(10000),
});

async function getOrCreateAccount(
  supabase: ReturnType<typeof createSupabaseClient>,
  agencyId: string,
  platform: string,
  accountRef: string
): Promise<{ id: string; client_id: string | null; isNew: boolean }> {
  // Try to find existing account
  const { data: existing } = await supabase
    .from("client_accounts")
    .select("id, client_id")
    .eq("agency_id", agencyId)
    .eq("platform", platform)
    .eq("external_id", accountRef)
    .maybeSingle();

  if (existing) {
    return { id: existing.id, client_id: existing.client_id, isNew: false };
  }

  // Create placeholder account
  const { data, error } = await supabase
    .from("client_accounts")
    .insert({
      agency_id: agencyId,
      platform,
      external_id: accountRef,
      account_name: accountRef,
      client_id: null,
      match_confidence: 0,
      match_reason: "auto-created from ingest",
      confirmed: false,
    })
    .select("id, client_id")
    .single();

  if (error || !data) {
    throw new Error("Could not create placeholder account");
  }

  return { id: data.id, client_id: null, isNew: true };
}

async function logIngest(
  supabase: ReturnType<typeof createSupabaseClient>,
  agencyId: string,
  platform: string,
  accountRef: string,
  rowCount: number,
  status: string
) {
  await supabase.from("ingest_log").insert({
    agency_id: agencyId,
    platform,
    account_ref: accountRef,
    row_count: rowCount,
    status,
  });
}

function validateDate(dateStr: string): Date | null {
  const date = new Date(dateStr);
  return isNaN(date.getTime()) ? null : date;
}

function isValidRow(row: z.infer<typeof rowSchema>): boolean {
  if (!validateDate(row.date)) return false;
  if (row.spend !== null && row.spend !== undefined && (row.spend < 0 || isNaN(row.spend))) return false;
  if (row.impressions !== null && row.impressions !== undefined && (row.impressions < 0 || isNaN(row.impressions))) return false;
  if (row.clicks !== null && row.clicks !== undefined && (row.clicks < 0 || isNaN(row.clicks))) return false;
  if (row.conversions !== null && row.conversions !== undefined && (row.conversions < 0 || isNaN(row.conversions))) return false;
  if (row.conversion_value !== null && row.conversion_value !== undefined && (row.conversion_value < 0 || isNaN(row.conversion_value))) return false;
  if (row.sessions !== null && row.sessions !== undefined && (row.sessions < 0 || isNaN(row.sessions))) return false;
  if (row.users !== null && row.users !== undefined && (row.users < 0 || isNaN(row.users))) return false;
  if (row.revenue !== null && row.revenue !== undefined && (row.revenue < 0 || isNaN(row.revenue))) return false;
  return true;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ platform: string }> }
): Promise<Response> {
  const { platform } = await context.params;

  if (!VALID_PLATFORMS.has(platform)) {
    return Response.json({ error: "Invalid platform" }, { status: 400 });
  }

  // Authenticate using ingest token
  const agency = await authenticateIngest(request);
  if (!agency) {
    return Response.json({ error: "Invalid or missing ingest token" }, { status: 401 });
  }

  // Check payload size (1 MB limit)
  const contentLength = request.headers.get("content-length");
  if (contentLength && parseInt(contentLength, 10) > 1024 * 1024) {
    return Response.json({ error: "Payload too large (max 1 MB)" }, { status: 413 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Malformed JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid request body", details: parsed.error.flatten() }, { status: 400 });
  }

  const { account_ref, rows } = parsed.data;
  const supabase = createSupabaseClient();

  // Get or create client_account
  const account = await getOrCreateAccount(supabase, agency.id, platform, account_ref);
  const isMapped = account.client_id !== null;

  // Validate and filter rows
  const validRows = rows.filter(isValidRow);
  const skipped = rows.length - validRows.length;

  if (validRows.length === 0) {
    await logIngest(supabase, agency.id, platform, account_ref, 0, "no_valid_rows");
    return Response.json({
      received: rows.length,
      upserted: 0,
      skipped,
      account_status: isMapped ? "mapped" : "unmapped",
    });
  }

  // Prepare daily_metrics upsert
  const metricRows = validRows.map((row) => ({
    agency_id: agency.id,
    client_id: account.client_id,
    client_account_id: account.id,
    platform,
    metric_date: row.date,
    spend: row.spend ?? 0,
    impressions: row.impressions ?? 0,
    clicks: row.clicks ?? 0,
    conversions: row.conversions ?? 0,
    conversion_value: row.conversion_value ?? 0,
    sessions: row.sessions ?? 0,
    users: row.users ?? 0,
    revenue: row.revenue ?? 0,
    currency: "USD",
  }));

  const { error: metricsError } = await supabase.from("daily_metrics").upsert(metricRows, {
    onConflict: "agency_id,client_account_id,metric_date",
  });

  if (metricsError) {
    await logIngest(supabase, agency.id, platform, account_ref, validRows.length, "metrics_upsert_failed");
    return Response.json({ error: "Failed to upsert metrics" }, { status: 500 });
  }

  // Prepare campaigns upsert for rows with campaign_id
  const campaignRows = validRows
    .filter((row) => row.campaign_id)
    .map((row) => ({
      agency_id: agency.id,
      client_account_id: account.id,
      external_id: row.campaign_id!,
      name: row.campaign_name ?? null,
      status: null,
      metric_date: row.date,
      spend: row.spend ?? 0,
      clicks: row.clicks ?? 0,
      impressions: row.impressions ?? 0,
      conversions: row.conversions ?? 0,
      conversion_value: row.conversion_value ?? 0,
    }));

  if (campaignRows.length > 0) {
    const { error: campaignsError } = await supabase.from("campaigns").upsert(campaignRows, {
      onConflict: "agency_id,external_id,metric_date",
    });
    if (campaignsError) {
      // Don't fail the whole request if campaigns fail, just log
      console.error("Campaign upsert failed:", campaignsError);
    }
  }

  // Log successful ingest
  await logIngest(supabase, agency.id, platform, account_ref, validRows.length, "ok");

  // If new account was created, raise alert
  if (account.isNew) {
    await supabase.from("alerts").insert({
      agency_id: agency.id,
      client_account_id: account.id,
      rule_code: "new_account_detected",
      severity: "info",
      message: `New ${platform} account detected: ${account_ref}`,
      dedupe_key: `new_account_${agency.id}_${platform}_${account_ref}`,
    });
  }

  return Response.json({
    received: rows.length,
    upserted: validRows.length,
    skipped,
    account_status: isMapped ? "mapped" : "unmapped",
  });
}
