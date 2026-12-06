import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { validateEnv } from "@/lib/env";
import { redact } from "@/lib/logger";
import { proxy } from "@/proxy";
import { clientIp } from "@/lib/auth/client-ip";

describe("client address for rate limits", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("uses the address our proxy sets, not one the client sends", () => {
    expect(clientIp(h({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4" }))).toBe("203.0.113.9");
    // Nginx/Caddy append the real peer last; a forged first entry is ignored.
    expect(clientIp(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({}))).toBeNull();
  });
});

const base = { DATABASE_URL: "postgresql://u:p@db:5432/tsb", APP_URL: "https://portal.example.com", REDIS_URL: "redis://:x@redis:6379/0" };

describe("environment validation", () => {
  it("accepts a valid production configuration", () => {
    expect(validateEnv({ ...base, NODE_ENV: "production" } as NodeJS.ProcessEnv).ok).toBe(true);
  });
  it("names the bad variables without printing values", () => {
    const r = validateEnv({ NODE_ENV: "production", DATABASE_URL: "mysql://secret-host", APP_URL: "http://portal.example.com", SMTP_HOST: "smtp.x" } as NodeJS.ProcessEnv);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const text = r.problems.join("\n");
    expect(text).toMatch(/DATABASE_URL/);
    expect(text).toMatch(/APP_URL: must use https/);
    expect(text).toMatch(/REDIS_URL: required in production/);
    expect(text).toMatch(/SMTP_FROM/);
    expect(text).not.toContain("secret-host");
  });
  it("rejects the placeholder passwords from .env.production.example", () => {
    const r = validateEnv({ ...base, NODE_ENV: "production", DATABASE_URL: "postgresql://tsb:change-me-long-random@postgres:5432/tsb", REDIS_URL: "redis://:change-me-long-random@redis:6379/0" } as NodeJS.ProcessEnv);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(" ")).toMatch(/DATABASE_URL.*placeholder[\s\S]*REDIS_URL.*placeholder/);
  });
  it("rejects the development database password in production", () => {
    const r = validateEnv({ ...base, NODE_ENV: "production", DATABASE_URL: "postgresql://tsb:tsb_dev_password@db/tsb" } as NodeJS.ProcessEnv);
    expect(r.ok).toBe(false);
  });
});

describe("log redaction", () => {
  it("masks secrets, bank details and URL credentials", () => {
    const out = JSON.stringify(redact({ password: "p", nested: { bankAccountNumber: "123", transactionReference: "UTR1", note: "ok" }, url: "postgresql://u:pw@h/db", authorization: "Bearer x" }));
    for (const s of ['"p"', "123", "UTR1", ":pw@", "Bearer x"]) expect(out).not.toContain(s);
    expect(out).toContain('"note":"ok"');
  });
});

describe("CSRF proxy", () => {
  const req = (method: string, headers: Record<string, string>) => new NextRequest("http://portal.local/api/candidates", { method, headers: { host: "portal.local", ...headers } });
  it("blocks cross-site state-changing requests", async () => {
    expect(proxy(req("POST", { origin: "https://evil.example" })).status).toBe(403);
    expect(proxy(req("DELETE", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(proxy(req("POST", { origin: "not a url" })).status).toBe(403);
  });
  it("allows same-origin and safe requests", () => {
    expect(proxy(req("POST", { origin: "http://portal.local", "sec-fetch-site": "same-origin" })).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(req("GET", { origin: "https://evil.example" })).headers.get("x-middleware-next")).toBe("1");
  });
});
