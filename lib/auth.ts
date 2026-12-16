export function requireAdmin(request: Request): Response | null {
  const secret = process.env.ADMIN_SECRET;
  const supplied = request.headers.get("x-admin-secret");
  if (!secret || !supplied || supplied !== secret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
