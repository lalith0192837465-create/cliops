import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";
import { backfillClientIds } from "@/lib/ingest";

const schema = z.object({
  agencyId: z.string().uuid(),
  assignments: z.array(z.object({
    accountId: z.string().uuid(),
    clientId: z.string().uuid().nullable()
  })).max(1000)
});

export async function POST(request: Request): Promise<Response> {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  let raw: unknown;
  try { raw = await request.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "Invalid request body", details: parsed.error.flatten() }, { status: 400 });

  const { agencyId, assignments } = parsed.data;

  if (new Set(assignments.map(a => a.accountId)).size !== assignments.length) {
    return Response.json({ error: "Duplicate account assignments" }, { status: 400 });
  }

  try {
    const db = createSupabaseClient();
    const accountIds = assignments.map(a => a.accountId);
    const clientIds = [...new Set(assignments.map(a => a.clientId).filter((id): id is string => id !== null))];

    if (!accountIds.length) return Response.json({ confirmed: 0, unassigned: 0, backfilled: { dailyMetricsUpdated: 0, campaignsUpdated: 0 } });

    const [{ data: accounts, error: accountError }, { data: clients, error: clientError }] = await Promise.all([
      db.from("client_accounts").select("id, confirmed").eq("agency_id", agencyId).in("id", accountIds),
      clientIds.length ? db.from("clients").select("id, display_name").eq("agency_id", agencyId).in("id", clientIds) : Promise.resolve({ data: [], error: null })
    ]);

    if (accountError || clientError) return Response.json({ error: "Could not validate assignments" }, { status: 500 });
    if ((accounts ?? []).length !== accountIds.length) return Response.json({ error: "One or more accounts do not belong to this agency" }, { status: 400 });
    if ((clients ?? []).length !== clientIds.length) return Response.json({ error: "One or more clients do not belong to this agency" }, { status: 400 });

    const names = new Map((clients ?? []).map((c: { id: string; display_name: string }) => [c.id, c.display_name]));
    let confirmed = 0;
    let unassigned = 0;

    for (const assignment of assignments) {
      if (assignment.clientId === null) {
        const { error } = await db.from("client_accounts").update({
          client_id: null,
          client_name: null,
          match_confidence: 0,
          match_reason: "no match",
          confirmed: false
        }).eq("id", assignment.accountId).eq("agency_id", agencyId);
        if (error) return Response.json({ error: "Could not save assignments" }, { status: 500 });
        unassigned++;
        continue;
      }

      const { error } = await db.from("client_accounts").update({
        client_id: assignment.clientId,
        client_name: names.get(assignment.clientId),
        confirmed: true
      }).eq("id", assignment.accountId).eq("agency_id", agencyId);
      if (error) return Response.json({ error: "Could not save assignments" }, { status: 500 });
      confirmed++;
    }

    // Backfill client_id on daily_metrics and campaigns for newly confirmed accounts
    const backfillResult = await backfillClientIds(agencyId);

    return Response.json({ confirmed, unassigned, backfilled: backfillResult });
  } catch {
    return Response.json({ error: "Could not confirm mapping" }, { status: 500 });
  }
}
