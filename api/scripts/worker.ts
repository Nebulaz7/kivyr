/**
 * Runs the worker loop: closes expired sessions and appends equity snapshots.
 *
 * This spends no money and touches no live path. It only reads paper state and
 * writes `equity_snapshots`.
 *
 * Usage:
 *   node scripts/worker.ts               # loop forever, WORKER_INTERVAL_MS apart
 *   node scripts/worker.ts --once        # one tick, useful for a manual check
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY in api/.env, like every other DB script.
 */
import { supabaseCredentials } from "../src/db/env.ts";
import { startWorker, tick } from "../src/worker/loop.ts";

function parseArgs(argv: string[]): { once: boolean; intervalMs: number } {
  const once = argv.includes("--once");
  const raw = Number(process.env.WORKER_INTERVAL_MS ?? "30000");
  const intervalMs = Number.isFinite(raw) && raw > 0 ? raw : 30000;
  return { once, intervalMs };
}

async function main(): Promise<void> {
  // Fail fast with the "add it to api/.env" message instead of a cryptic error
  // on the first DB call.
  supabaseCredentials();

  const { once, intervalMs } = parseArgs(process.argv.slice(2));

  if (once) {
    const result = await tick();
    console.log(
      `tick: closed=${result.closed} snapshotted=${result.snapshotted} errors=${result.errors.length}`,
    );
    for (const err of result.errors) {
      console.error(`  ${err.scope} ${err.id}: ${err.message}`);
    }
    // Never `process.exit()` here: on Windows that trips an undici assertion
    // while sockets are still closing. Setting the code lets the loop drain.
    if (result.errors.length) process.exitCode = 1;
    return;
  }

  const worker = startWorker({ intervalMs });
  console.log(`worker: running every ${intervalMs}ms (Ctrl-C to stop)`);

  const shutdown = () => {
    console.log("\nworker: stopping");
    worker.stop();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
