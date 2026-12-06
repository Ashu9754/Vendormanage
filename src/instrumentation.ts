/**
 * Server start-up: validates the environment (fails fast in production), and
 * when IMPORT_WORKER_EMBEDDED=true runs the import worker and email dispatcher
 * inside the web process (dev / single-instance deploys).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertEnv } = await import("./lib/env");
  assertEnv("web");
  if (process.env.IMPORT_WORKER_EMBEDDED === "true") {
    const { startEmailDispatcher, startImportWorker } = await import("./lib/imports/queue");
    if (process.env.REDIS_URL) {
      startImportWorker();
      console.log("[import-worker] embedded worker started");
    }
    startEmailDispatcher();
  }
}

/** Error monitoring: every unhandled server error becomes one structured (redacted) log line. */
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routerKind: string; routePath: string; routeType: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logger } = await import("./lib/logger");
  logger.error("unhandled request error", { error: err, method: request.method, path: request.path.split("?")[0], route: context.routePath, kind: context.routeType });
}
