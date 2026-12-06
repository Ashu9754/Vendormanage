import { prisma } from "./db";
import { plural } from "./format";

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

/** Readiness: database reachable, no failed/unfinished migration, Redis reachable when configured. */
export async function readiness() {
  const checks: Record<string, { ok: boolean; ms?: number; detail?: string }> = {};
  let t = Date.now();
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, 3000);
    checks.database = { ok: true, ms: Date.now() - t };
    const bad = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`;
    const n = Number(bad[0]?.n ?? 0);
    checks.migrations = n ? { ok: false, detail: `${plural(n, "migration")} failed or unfinished` } : { ok: true };
  } catch {
    checks.database = { ok: false, ms: Date.now() - t, detail: "unreachable" };
  }
  if (process.env.REDIS_URL) {
    t = Date.now();
    const { default: IORedis } = await import("ioredis");
    const r = new IORedis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2000, enableOfflineQueue: false });
    try {
      await withTimeout(r.connect().then(() => r.ping()), 2500);
      checks.redis = { ok: true, ms: Date.now() - t };
    } catch {
      checks.redis = { ok: false, ms: Date.now() - t, detail: "unreachable" };
    } finally {
      r.disconnect();
    }
  }
  return { ok: Object.values(checks).every((c) => c.ok), checks };
}
