import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createSupabaseClient } from "@/lib/supabase";

type AlertRow = { id: number; agency_id: string; client_id: string; period: string | null; severity: "critical" | "warning" | "info"; message: string; drivers: unknown; investigation: string | null; created_at: string; client: { display_name: string } | { display_name: string }[] | null };
export async function GET(request: Request): Promise<Response> {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const agencyId = new URL(request.url).searchParams.get("agencyId");
  if (!agencyId || !z.string().uuid().safeParse(agencyId).success) return Response.json({ error: "Valid agencyId is required" }, { status: 400 });
  try {
    const db = createSupabaseClient();
    const rows: AlertRow[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.from("alerts").select("id,agency_id,client_id,period,severity,message,drivers,investigation,created_at,client:clients!inner(display_name)").eq("agency_id", agencyId).is("acknowledged_at", null).order("created_at", { ascending: false }).range(offset, offset + 999);
      if (error) throw error;
      const page = (data ?? []) as unknown as AlertRow[];
      rows.push(...page);
      if (page.length < 1000) break;
    }
    const clients = new Map<string, { name: string; alerts: AlertRow[] }>();
    for (const alert of rows) {
      const joined = Array.isArray(alert.client) ? alert.client[0] : alert.client;
      const group = clients.get(alert.client_id) ?? { name: joined?.display_name ?? "Client", alerts: [] };
      group.alerts.push(alert);
      clients.set(alert.client_id, group);
    }
    return Response.json([...clients].map(([clientId, group]) => ({ clientId, clientName: group.name, alerts: group.alerts })),{headers:{"cache-control":"no-store"}});
  } catch (error) {
    console.error("Open alert listing failed", error);
    return Response.json({ error: "Could not load alerts" }, { status: 500 });
  }
}
