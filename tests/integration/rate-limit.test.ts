import IORedis from "ioredis";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { rateLimit, resetRateLimit, setRateLimitRedis, type RateRedis } from "@/lib/rate-limit";

const key = () => `test:${Math.random().toString(36).slice(2)}`;
const allow = async (k: string, limit: number, times: number, windowMs = 60_000) => {
  let ok = 0;
  for (let i = 0; i < times; i++) {
    try {
      await rateLimit(k, limit, windowMs);
      ok++;
    } catch (e) {
      expect(e).toMatchObject({ status: 429 });
    }
  }
  return ok;
};

describe("rate limiter (memory)", () => {
  afterEach(() => setRateLimitRedis(undefined));

  it("allows exactly the limit, then answers 429", async () => {
    setRateLimitRedis(null);
    expect(await allow(key(), 5, 8)).toBe(5);
  });

  it("starts a new window after it expires", async () => {
    setRateLimitRedis(null);
    const k = key();
    expect(await allow(k, 2, 3, 50)).toBe(2);
    await new Promise((r) => setTimeout(r, 70));
    expect(await allow(k, 2, 1, 50)).toBe(1);
  });

  it("keeps separate counters per key and can be reset", async () => {
    setRateLimitRedis(null);
    const a = key(), b = key();
    expect(await allow(a, 1, 2)).toBe(1);
    expect(await allow(b, 1, 1)).toBe(1);
    await resetRateLimit(a);
    expect(await allow(a, 1, 1)).toBe(1);
  });

  it("still limits (per process) when Redis fails, instead of letting everything through", async () => {
    const broken: RateRedis = {
      multi: () => { throw new Error("connection refused"); },
      del: async () => 0,
    };
    setRateLimitRedis(broken);
    expect(await allow(key(), 3, 6)).toBe(3);
  });
});

describe.skipIf(!process.env.TEST_REDIS_URL)("rate limiter (Redis, shared across instances)", () => {
  const clients: IORedis[] = [];
  afterAll(async () => {
    setRateLimitRedis(undefined);
    await Promise.all(clients.map((c) => c.quit()));
  });

  it("counts across two separate connections, like two app servers", async () => {
    const a = new IORedis(process.env.TEST_REDIS_URL!);
    const b = new IORedis(process.env.TEST_REDIS_URL!);
    clients.push(a, b);
    const k = key();
    setRateLimitRedis(a as unknown as RateRedis);
    expect(await allow(k, 4, 3)).toBe(3);
    setRateLimitRedis(b as unknown as RateRedis);
    expect(await allow(k, 4, 3)).toBe(1); // only 1 left of the shared 4
    await resetRateLimit(k);
    expect(await allow(k, 4, 1)).toBe(1);
  });
});
