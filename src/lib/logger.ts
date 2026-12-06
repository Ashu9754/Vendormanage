/**
 * Structured JSON logging (one line per event) with secret redaction.
 * LOG_LEVEL = debug | info | warn | error (default info). Ship stdout/stderr to
 * your log platform; never log raw request bodies.
 */
type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|session|apikey|api_key|bankaccount|accountnumber|transactionreference|ifsc|upi|smtp_pass|database_url|redis_url/i;

export function redact(v: unknown, depth = 0): unknown {
  if (depth > 6 || v === null || typeof v !== "object") {
    if (typeof v === "string") return v.replace(/(postgres(?:ql)?|rediss?):\/\/[^@\s]+@/gi, "$1://***@");
    return v;
  }
  if (v instanceof Error) return { name: v.name, message: String(redact(v.message)), stack: process.env.NODE_ENV === "production" ? undefined : v.stack };
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SECRET_KEY.test(k) ? "[redacted]" : redact(x, depth + 1)]));
}

function log(level: Level, msg: string, ctx: Record<string, unknown> = {}) {
  const min = ORDER[(process.env.LOG_LEVEL as Level) ?? "info"] ?? 20;
  if (ORDER[level] < min || process.env.NODE_ENV === "test" && level !== "error" && !process.env.LOG_IN_TESTS) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, service: process.env.SERVICE_NAME ?? "tsb-portal", ...(redact(ctx) as object) });
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
}

export const logger = {
  debug: (m: string, c?: Record<string, unknown>) => log("debug", m, c),
  info: (m: string, c?: Record<string, unknown>) => log("info", m, c),
  warn: (m: string, c?: Record<string, unknown>) => log("warn", m, c),
  error: (m: string, c?: Record<string, unknown>) => log("error", m, c),
};
