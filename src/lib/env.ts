/**
 * Environment validation. Called at server start (instrumentation) and by the
 * worker; in production an invalid configuration stops the process before it
 * serves traffic. Values are never logged — only the names of bad variables.
 */
import { z } from "zod";

const url = (protocols: string[]) => z.string().url().refine((v) => protocols.some((p) => v.startsWith(p)), { message: `must start with ${protocols.join(" or ")}` });
const bool = z.enum(["true", "false"]).optional();

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: url(["postgresql://", "postgres://"]),
    APP_URL: url(["http://", "https://"]),
    REDIS_URL: url(["redis://", "rediss://"]).optional().or(z.literal("")),
    IMPORT_QUEUE_DRIVER: z.enum(["bullmq", "inline"]).optional(),
    IMPORT_WORKER_EMBEDDED: bool,
    IMPORT_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).optional(),
    SERVICE_NAME: z.string().optional(),
  })
  .superRefine((e, ctx) => {
    if (e.SMTP_HOST && !e.SMTP_FROM) ctx.addIssue({ code: "custom", path: ["SMTP_FROM"], message: "required when SMTP_HOST is set" });
    if (e.SMTP_USER && !e.SMTP_PASS) ctx.addIssue({ code: "custom", path: ["SMTP_PASS"], message: "required when SMTP_USER is set" });
    if (e.NODE_ENV === "production") {
      if (!e.APP_URL.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(e.APP_URL)) ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "must use https in production" });
      if (!e.REDIS_URL) ctx.addIssue({ code: "custom", path: ["REDIS_URL"], message: "required in production (durable import queue, shared rate limits)" });
      if (/tsb_dev_password|change-?me/i.test(e.DATABASE_URL)) ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "uses a development or placeholder password" });
      if (e.REDIS_URL && /change-?me/i.test(e.REDIS_URL)) ctx.addIssue({ code: "custom", path: ["REDIS_URL"], message: "uses a placeholder password" });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(source: NodeJS.ProcessEnv = process.env): { ok: true; env: Env } | { ok: false; problems: string[] } {
  const r = envSchema.safeParse(source);
  if (r.success) return { ok: true, env: r.data };
  return { ok: false, problems: r.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`) };
}

/** Throws (production) or warns (dev) on invalid configuration. */
export function assertEnv(where: string) {
  const r = validateEnv();
  if (r.ok) return r.env;
  const msg = `[${where}] invalid environment configuration:\n  - ${r.problems.join("\n  - ")}`;
  if (process.env.NODE_ENV === "production") throw new Error(msg);
  console.warn(msg);
  return null;
}
