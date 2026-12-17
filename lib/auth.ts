import { createHash, timingSafeEqual } from "node:crypto";
import { createSupabaseClient } from "@/lib/supabase";

export function isAdminSecret(supplied: string | null, expected = process.env.ADMIN_SECRET): boolean {
  if (!supplied || !expected) return false;
  return timingSafeEqual(createHash("sha256").update(supplied).digest(), createHash("sha256").update(expected).digest());
}
export async function requireAdmin(request: Request): Promise<Response | null> {
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("admin_session="))?.slice("admin_session=".length) ?? null;
  let token: string | null = null;
  try { token = cookie === null ? null : decodeURIComponent(cookie); } catch { token = null; }
  if (token) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    try {
      const db = createSupabaseClient();
      const { data, error } = await db.from("admin_sessions").select("token_hash,expires_at,revoked_at").eq("token_hash", tokenHash).maybeSingle();
      if (!error && data && data.revoked_at === null && Date.parse(data.expires_at) > Date.now()) {
        const storedHash = Buffer.from(data.token_hash, "hex");
        const suppliedHash = Buffer.from(tokenHash, "hex");
        if (storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash)) return null;
      }
    } catch { /* fail closed; legacy secrets below are constant-time compared */ }
  }
  const headerOk = isAdminSecret(request.headers.get("x-admin-secret"));
  const bearer = request.headers.get("authorization");
  const bearerOk = isAdminSecret(bearer?.startsWith("Bearer ") ? bearer.slice(7) : null);
  if (headerOk || bearerOk) return null;
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
