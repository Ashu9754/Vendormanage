import { readiness } from "@/lib/health";

/** Readiness probe for load balancers / orchestrators: 200 when DB, migrations and Redis are healthy, else 503. */
export const dynamic = "force-dynamic";
export async function GET() {
  const r = await readiness();
  return Response.json({ status: r.ok ? "ready" : "not_ready", checks: r.checks }, { status: r.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
