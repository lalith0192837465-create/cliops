export function GET(): Response {
  return Response.json({ ok: true, ts: new Date().toISOString() });
}
