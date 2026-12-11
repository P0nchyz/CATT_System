/**
 * Container healthcheck for the worker (`node dist/healthcheck.js`, exit 0 = healthy).
 * Deliberately standalone: no Nest, no DB connection, only the heartbeat file the worker
 * writes (see `WorkerHeartbeat`). Starts in a few milliseconds.
 */
import { stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Keep in sync with WORKER_HEARTBEAT_FILE in config/env.schema.ts (healthcheck.spec.ts checks).
export const DEFAULT_HEARTBEAT_FILE = "/tmp/catt-worker-heartbeat";
/** Three missed beats at the default 15s interval. */
export const DEFAULT_MAX_AGE_SECONDS = 45;

export type HeartbeatStatus = { healthy: true } | { healthy: false; reason: string };

export async function checkHeartbeat(
  file: string,
  maxAgeSeconds: number,
  now = Date.now(),
): Promise<HeartbeatStatus> {
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(file)).mtimeMs;
  } catch {
    return { healthy: false, reason: `no heartbeat file at ${file}` };
  }
  const ageSeconds = (now - mtimeMs) / 1000;
  return ageSeconds <= maxAgeSeconds
    ? { healthy: true }
    : {
        healthy: false,
        reason: `last heartbeat ${Math.round(ageSeconds)}s ago (max ${maxAgeSeconds}s)`,
      };
}

async function main() {
  const result = await checkHeartbeat(
    process.env.WORKER_HEARTBEAT_FILE ?? DEFAULT_HEARTBEAT_FILE,
    Number(process.env.WORKER_HEARTBEAT_MAX_AGE_SECONDS ?? DEFAULT_MAX_AGE_SECONDS),
  );
  if (result.healthy) return;
  console.error(`unhealthy: ${result.reason}`);
  process.exit(1);
}

// Run only when executed directly, so tests can import the helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
