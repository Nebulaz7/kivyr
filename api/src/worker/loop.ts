/**
 * The worker tick: the one thing in Kivyr that runs on a clock.
 *
 * Two jobs, both idempotent, so a missed tick or a doubled one is harmless:
 *
 *   1. Close sessions whose time is up. Otherwise a session only ends when an
 *      agent asks it to, and a quiet agent leaves a session running forever.
 *   2. Snapshot the equity of every account that is doing something, so the
 *      curve has points between trades instead of only at fills.
 *
 * It holds no state and reads everything from the database, which is what lets
 * `--once` behave exactly like a single tick of the long-running loop.
 */
import { endPaperSession, getPortfolio } from "../paper/portfolio.ts";
import {
  getAccount,
  insertEquitySnapshot,
  listOverdueSessions,
  listWorkerAccounts,
} from "../paper/store.ts";

export interface TickError {
  scope: "session" | "snapshot";
  id: string;
  message: string;
}

export interface TickResult {
  closed: number;
  snapshotted: number;
  errors: TickError[];
}

/**
 * One pass over everything the worker owns. Never throws: a single bad account
 * is recorded in `errors` and the tick continues, because one broken row must
 * not stall snapshots for every other account.
 */
export async function tick(now: Date = new Date()): Promise<TickResult> {
  const result: TickResult = { closed: 0, snapshotted: 0, errors: [] };

  const overdue = await listOverdueSessions(now.toISOString());
  for (const session of overdue) {
    try {
      const account = await getAccount(session.accountId);
      if (!account) throw new Error(`no paper account ${session.accountId}`);
      await endPaperSession(account.userId, session.id);
      result.closed += 1;
    } catch (err) {
      result.errors.push({ scope: "session", id: session.id, message: describe(err) });
    }
  }

  const accounts = await listWorkerAccounts();
  for (const account of accounts) {
    try {
      // `getPortfolio` sweeps resting orders as a side effect, so a tick is also
      // a chance for a limit order to fill even if nobody has opened the app.
      const portfolio = await getPortfolio(account.userId);
      await insertEquitySnapshot({
        accountId: account.id,
        sessionId: account.sessionId,
        equity: portfolio.equity,
        cash: portfolio.cash,
      });
      result.snapshotted += 1;
    } catch (err) {
      result.errors.push({ scope: "snapshot", id: account.id, message: describe(err) });
    }
  }

  return result;
}

export interface WorkerHandle {
  stop: () => void;
}

/**
 * Starts the loop. Returns a handle rather than blocking, so `main.ts` or a
 * script can own the process lifecycle and shut down cleanly on a signal.
 *
 * An in-flight guard skips a tick if the previous one is still running: a slow
 * price fetch must not stack ticks on top of each other.
 */
export function startWorker(options: { intervalMs: number }, log: (line: string) => void = console.log): WorkerHandle {
  let running = false;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const result = await tick();
      if (result.closed || result.snapshotted || result.errors.length) {
        log(
          `[worker] closed=${result.closed} snapshotted=${result.snapshotted} errors=${result.errors.length}`,
        );
      }
      for (const err of result.errors) {
        log(`[worker] ${err.scope} ${err.id}: ${err.message}`);
      }
    } catch (err) {
      log(`[worker] tick failed: ${describe(err)}`);
    } finally {
      running = false;
    }
  };

  timer = setInterval(() => void run(), options.intervalMs);
  // Fire once now so the first point is not delayed by a whole interval.
  void run();

  return {
    stop: () => {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
