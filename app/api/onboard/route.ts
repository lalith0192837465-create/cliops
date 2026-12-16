import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase";

const bodySchema = z.object({
  agencyName: z.string().trim().min(1).max(200),
  deliveryMethod: z.enum(["slack", "email"]),
  deliveryTarget: z.string().trim().min(1).max(320),
  brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

function slugify(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "agency";
}

const VALID_PLATFORMS = [
  "google_ads", "meta", "ga4", "gsc", "linkedin", "microsoft", "tiktok", "amazon", "other"
];

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try { raw = await request.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "Invalid request body", details: parsed.error.flatten() }, { status: 400 });

  const supabase = createSupabaseClient();
  const { agencyName, deliveryMethod, deliveryTarget, brandColor } = parsed.data;
  const base = slugify(agencyName);
  let slug = base;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: existing, error: lookupError } = await supabase.from("agencies").select("id").eq("slug", slug).maybeSingle();
    if (lookupError) return Response.json({ error: "Could not check agency slug" }, { status: 500 });
    if (!existing) break;
    slug = `${base}-${randomBytes(3).toString("hex")}`;
  }
  const ingestToken = randomBytes(32).toString("base64url");
  const agency: { slug: string; name: string; ingest_token: string; delivery_method: "slack" | "email"; delivery_target: string; status: "pending"; brand_color?: string } = {
    slug, name: agencyName, ingest_token: ingestToken, delivery_method: deliveryMethod, delivery_target: deliveryTarget, status: "pending",
  };
  if (brandColor) agency.brand_color = brandColor;
  const { data, error } = await supabase.from("agencies").insert(agency).select("id, slug").single();
  if (error || !data) return Response.json({ error: "Could not create agency" }, { status: 500 });

  // Build ingest kit
  const host = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const ingestUrls: Record<string, string> = {};
  for (const platform of VALID_PLATFORMS) {
    ingestUrls[platform] = `${host}/api/ingest/${platform}`;
  }

  return Response.json({
    agencyId: data.id,
    slug: data.slug,
    ingestToken,
    ingestKit: {
      ingestUrls,
      ingestToken,
      makeStepsUrl: `${host}/docs/make`,
    }
  }, { status: 201 });
}
