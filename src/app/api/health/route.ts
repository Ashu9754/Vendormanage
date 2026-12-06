/** Liveness probe: the process is up and serving. No dependencies, no details. */
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ status: "ok", time: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
