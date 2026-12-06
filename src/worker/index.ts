/** Standalone import worker: `npm run worker`. Run one or more instances alongside the web app. */
import { closeQueue, queueDriver, startEmailDispatcher, startImportWorker } from "../lib/imports/queue";
import { prisma } from "../lib/db";
import { assertEnv } from "../lib/env";

assertEnv("worker");

if (queueDriver() !== "bullmq") {
  console.error("REDIS_URL is not set; the standalone worker needs Redis (IMPORT_QUEUE_DRIVER=bullmq).");
  process.exit(1);
}
const concurrency = Number(process.env.IMPORT_WORKER_CONCURRENCY ?? 2);
const worker = startImportWorker({ concurrency });
startEmailDispatcher();
worker.on("ready", () => console.log(`[import-worker] ready (concurrency ${concurrency})`));
worker.on("completed", (job) => console.log(`[import-worker] run ${job.data.runId} completed`));

async function shutdown(sig: string) {
  console.log(`[import-worker] ${sig} received, finishing current jobs…`);
  await closeQueue();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
