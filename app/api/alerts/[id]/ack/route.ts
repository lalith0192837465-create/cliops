import { z } from "zod";
import { acknowledgeAlert } from "@/lib/alerts";
import { requireAdmin } from "@/lib/auth";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const { id } = await context.params;
  const alertId = z.coerce.number().int().positive().safeParse(id);
  const agencyId = new URL(request.url).searchParams.get("agencyId");
  if (!alertId.success || !agencyId || !z.string().uuid().safeParse(agencyId).success) {
    return Response.json({ error: "Valid alert id and agencyId are required" }, { status: 400 });
  }
  try {
    const updated = await acknowledgeAlert(agencyId, alertId.data);
    return updated ? Response.json({ ok: true }) : Response.json({ error: "Alert not found or already acknowledged" }, { status: 404 });
  } catch (error) {
    console.error("Alert acknowledgement failed", error);
    return Response.json({ error: "Could not acknowledge alert" }, { status: 500 });
  }
}
