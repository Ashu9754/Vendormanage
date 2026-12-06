/**
 * Import queue. Production: BullMQ on Redis (REDIS_URL) with a separate worker
 * process (`npm run worker`) or the worker embedded in the Next.js server
 * (IMPORT_WORKER_EMBEDDED=true). Without REDIS_URL, runs execute in-process
 * ("inline" driver) — real processing, but not durable across restarts.
 */
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { markRunFailed, processRun } from "./processor";
import { markReportRunFailed, processReportRun } from "../reports/processor";

export type JobKind = "assignment-import" | "client-report";
const handlers: Record<JobKind, { run: (id: string) => Promise<void>; fail: (id: string, msg: string) => Promise<void>; prefix: string }> = {
  "assignment-import": { run: processRun, fail: markRunFailed, prefix: "run" },
  "client-report": { run: processReportRun, fail: markReportRunFailed, prefix: "report" },
};

export const QUEUE_NAME = "assignment-imports";
const ATTEMPTS = 3;

export const queueDriver = (): "bullmq" | "inline" =>
  (process.env.IMPORT_QUEUE_DRIVER as "bullmq" | "inline" | undefined) ?? (process.env.REDIS_URL ? "bullmq" : "inline");

function connection(): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

const g = globalThis as unknown as { __tsbImportQueue?: Queue; __tsbImportWorker?: Worker; __tsbInline?: Set<string> };

function queue() {
  return (g.__tsbImportQueue ??= new Queue(QUEUE_NAME, { connection: connection() }));
}

async function runInline(runId: string, kind: JobKind) {
  const running = (g.__tsbInline ??= new Set());
  if (running.has(runId)) return;
  running.add(runId);
  const h = handlers[kind];
  try {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        await h.run(runId);
        return;
      } catch (e) {
        if (attempt === ATTEMPTS) await h.fail(runId, (e as Error).message);
        else await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      }
    }
  } finally {
    running.delete(runId);
  }
}

/** Enqueue a run. jobId = run id, so enqueuing the same run twice is a no-op (no concurrent duplicate processing). */
export async function enqueueRun(runId: string, opts: { wait?: boolean; kind?: JobKind } = {}) {
  const kind = opts.kind ?? "assignment-import";
  if (queueDriver() === "inline") {
    const p = runInline(runId, kind);
    if (opts.wait) await p;
    else void p;
    return;
  }
  await queue().add(
    kind,
    { runId, kind },
    { jobId: `${handlers[kind].prefix}-${runId}`, attempts: ATTEMPTS, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: { count: 1000 }, removeOnFail: { count: 5000 } },
  );
}

export function startImportWorker(opts: { concurrency?: number } = {}) {
  if (g.__tsbImportWorker) return g.__tsbImportWorker;
  const worker = new Worker(QUEUE_NAME, async (job) => handlers[(job.data.kind as JobKind) ?? "assignment-import"].run(job.data.runId as string), {
    connection: connection(),
    concurrency: opts.concurrency ?? 2, // different imports in parallel; rows inside a run are sequential
    lockDuration: 60_000,
  });
  worker.on("failed", async (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) await handlers[(job.data.kind as JobKind) ?? "assignment-import"].fail(job.data.runId, err.message).catch(() => {});
  });
  worker.on("error", (err) => console.error("[import-worker]", err.message));
  g.__tsbImportWorker = worker;
  return worker;
}

export async function closeQueue() {
  await g.__tsbImportWorker?.close();
  await g.__tsbImportQueue?.close();
  g.__tsbImportWorker = undefined;
  g.__tsbImportQueue = undefined;
}

const gd = globalThis as unknown as { __tsbEmailTimer?: ReturnType<typeof setInterval> };

/** Sends queued notification emails every 30 s (safe with several processes: rows are claimed with SKIP LOCKED). */
export function startEmailDispatcher(intervalMs = 30_000) {
  if (gd.__tsbEmailTimer) return;
  gd.__tsbEmailTimer = setInterval(() => {
    import("../notify").then((m) => m.dispatchPendingEmails()).catch((e) => console.error("[email-dispatcher]", (e as Error).message));
  }, intervalMs);
  gd.__tsbEmailTimer.unref?.();
}
