/**
 * Fixed-window rate limiter. Uses Redis (shared across app instances) when
 * REDIS_URL is set, otherwise per-process memory. If Redis is slow or down the
 * limiter falls back to the per-process counter (logged), so limits still apply
 * and an outage of the cache never locks users out.
 */
import { TooManyRequests } from "./errors";
import { logger } from "./logger";

const buckets = new Map<string, { count: number; resetAt: number }>();
interface Chain {
  incr(k: string): Chain;
  pexpire(k: string, ms: number, mode: "NX"): Chain;
  exec(): Promise<[Error | null, unknown][] | null>;
}
export type RateRedis = { multi(): Chain; del(k: string): Promise<unknown>; quit?(): Promise<unknown> };
const g = globalThis as unknown as { __tsbRateRedis?: RateRedis | null };
const REDIS_TIMEOUT_MS = 1500;

async function redis(): Promise<RateRedis | null> {
  if (g.__tsbRateRedis !== undefined) return g.__tsbRateRedis;
  if (!process.env.REDIS_URL || process.env.NODE_ENV === "test") return null;
  try {
    const { default: IORedis } = await import("ioredis");
    // The offline queue lets the first commands wait for the initial connection
    // (bounded by REDIS_TIMEOUT_MS below) instead of failing while it opens.
    g.__tsbRateRedis = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: true, connectTimeout: 2000 }) as unknown as RateRedis;
  } catch (e) {
    logger.warn("rate limiter: redis unavailable, using memory", { error: e });
    g.__tsbRateRedis = null;
  }
  return g.__tsbRateRedis;
}

/** Tests: use a specific Redis client (or null for memory only); undefined restores the default. */
export function setRateLimitRedis(client: RateRedis | null | undefined) {
  g.__tsbRateRedis = client;
}

function memory(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  b.count++;
  if (b.count > limit) throw TooManyRequests();
}

export async function rateLimit(key: string, limit: number, windowMs: number) {
  const r = await redis();
  if (r) {
    try {
      const k = `rl:${key}`;
      const res = await Promise.race([
        r.multi().incr(k).pexpire(k, windowMs, "NX").exec(),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`redis timeout after ${REDIS_TIMEOUT_MS}ms`)), REDIS_TIMEOUT_MS)),
      ]);
      const count = Number(res?.[0]?.[1] ?? 0);
      if (count > limit) throw TooManyRequests();
      return;
    } catch (e) {
      if ((e as { status?: number }).status === 429) throw e;
      logger.warn("rate limiter: redis error, using per-process limit", { error: e });
    }
  }
  memory(key, limit, windowMs);
}

export async function resetRateLimit(key: string) {
  buckets.delete(key);
  const r = await redis();
  if (r) await r.del(`rl:${key}`).catch(() => {});
}
