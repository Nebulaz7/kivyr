/**
 * A paper session that actually persists.
 *
 * `paper-session.ts` proved the math. This proves the storage: every step goes
 * through the real write path — order row, `paper_execute_fill`, position
 * upsert, fill row, equity snapshot — and then the ledger is reconciled from
 * what the database holds, not from what this process remembers.
 *
 * That difference is the point. An in-memory reconciliation can only prove the
 * engine is right; a read-back reconciliation proves the columns, the RPC and
 * the rounding all agree with the engine.
 *
 * Usage:
 *   node scripts/paper-db-session.ts                  # the only profile, if there is one
 *   node scripts/paper-db-session.ts --user-id <uuid>
 *   node scripts/paper-db-session.ts --email you@example.com
 *   node scripts/paper-db-session.ts --reset          # wipe this account first
 *   node scripts/paper-db-session.ts --list           # show profiles
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY in api/.env. Nothing here spends money.
 */
import { select } from "../src/db/client.ts";
import { supabaseCredentials } from "../src/db/env.ts";
import { getPrice } from "../src/prices/service.ts";
import {
  createOrder,
  executeFill,
  findLiveAsset,
  getAccount,
  getAccountByUser,
  getPosition,
  listFillsForOrders,
  listPositions,
  resetPaperAccount,
  type PaperAccount,
} from "../src/paper/store.ts";
import {
  applyFillToAccount,
  computeFill,
  dec,
  equity,
  qty as roundQty,
  usd,
  type PositionState,
} from "@kivyr/engine";

interface Step {
  label: string;
  side: "buy" | "sell";
  notionalUsd?: string;
  closeAll?: boolean;
  markFactor: string;
}

/** Same shape as paper-session.ts, so the two runs can be compared by eye. */
const STEPS: Step[] = [
  { label: "open long", side: "buy", notionalUsd: "5000", markFactor: "1" },
  { label: "add to the long", side: "buy", notionalUsd: "3000", markFactor: "1.008" },
  { label: "trim on a dip", side: "sell", notionalUsd: "4000", markFactor: "0.988" },
  { label: "sell through: flip to short", side: "sell", notionalUsd: "8000", markFactor: "0.995" },
  { label: "cover the rest", side: "buy", closeAll: true, markFactor: "0.980" },
];

interface Args {
  userId?: string;
  email?: string;
  symbol?: string;
  reset: boolean;
  list: boolean;
}

const args = parseArgs(process.argv.slice(2));
const SYMBOL = args.symbol ?? "SOL";

async function main(): Promise<void> {
  // Fail on missing credentials before doing anything else: the error message
  // is the setup instructions.
  supabaseCredentials();

  if (args.list) {
    await listProfiles();
    return;
  }

  const userId = await resolveUserId();
  let account = await getAccountByUser(userId);
  if (!account) {
    throw new Error(
      `user ${userId} has no paper account. Migration 0007 creates one on signup; ` +
        `if this persists, that migration has not been applied.`,
    );
  }

  const asset = await findLiveAsset(SYMBOL, { type: "spot" });
  if (!asset) {
    throw new Error(
      `${SYMBOL} is not a live-tradeable defi spot asset in the database. ` +
        `Run: node scripts/sync-assets.ts`,
    );
  }

  const quote = await getPrice(asset.symbol, "spot");
  const entry = quote.price;

  const pristine = await isPristine(account);
  if (!pristine && !args.reset) {
    throw new Error(
      `paper account ${account.id} already has history (cash ${account.cashBalance}, ` +
        `starting ${account.startingBalance}). Re-run with --reset to wipe it first.`,
    );
  }
  if (args.reset) {
    await resetPaperAccount(account.id);
    const reloaded = await getAccount(account.id);
    if (!reloaded) throw new Error("account vanished during reset");
    account = reloaded;
  }

  console.log(`\n${asset.symbol}  ${asset.venue}/${asset.type}`);
  console.log(`real entry price ${entry}  [${quote.interval}]`);
  console.log(`account ${account.id}`);
  console.log(
    `cash ${account.cashBalance}  slippage ${account.slippageBps}bps  fee ${account.feeBps}bps\n`,
  );

  let cash = account.cashBalance;
  let position: PositionState = await currentPosition(account.id, asset.id);
  const orderIds: string[] = [];

  header();

  for (const [index, step] of STEPS.entries()) {
    const mark = dec(entry).mul(dec(step.markFactor)).toDecimalPlaces(12).toFixed();
    const size = stepSize(step, mark, position);
    if (size.lte(0)) throw new Error(`step "${step.label}" has nothing to trade`);

    const fill = computeFillFor(account, step, mark, size);
    const change = applyFillToAccount({
      cash,
      position,
      fill: { side: step.side, qty: fill.qty, price: fill.fillPrice, fee: fill.fee },
    });

    const marked = equity(change.cash, [{ position: change.position, markPrice: mark }]);

    const order = await createOrder({
      accountId: account.id,
      sessionId: null,
      // Deterministic, so a retried run with --reset reuses the same keys and a
      // run without it is caught by the pristine check rather than half-applied.
      idempotencyKey: `db-session:${index}`,
      assetId: asset.id,
      symbol: asset.symbol,
      side: step.side,
      type: "market",
      qty: fill.qty,
      slippageBps: account.slippageBps,
      feeBps: account.feeBps,
    });

    if (order.status !== "pending") {
      throw new Error(
        `order ${order.id} for step "${step.label}" is ${order.status}. ` +
          `Re-run with --reset.`,
      );
    }

    const result = await executeFill({
      accountId: account.id,
      orderId: order.id,
      assetId: asset.id,
      symbol: asset.symbol,
      midPrice: mark,
      fillPrice: fill.fillPrice,
      qty: fill.qty,
      fee: fill.fee,
      expectedCash: cash,
      expectedQty: position.qty,
      newCash: change.cash,
      newQty: change.position.qty,
      newAvgPrice: change.position.avgPrice,
      newRealizedPnl: change.position.realizedPnl,
      realizedDelta: change.positionChange.realizedPnlDelta,
      sessionId: null,
      equity: marked,
    });

    if (!result.filled) {
      throw new Error(`fill for step "${step.label}" was not applied: ${result.reason}`);
    }
    assertSame("cash", result.cash, change.cash);
    assertSame("qty", result.qty, change.position.qty);

    cash = change.cash;
    position = change.position;
    orderIds.push(order.id);

    row({
      step: step.label,
      side: step.side,
      mark: mark.slice(0, 12),
      fillPrice: fill.fillPrice,
      qty: fill.qty,
      fee: fill.fee,
      realized: change.positionChange.realizedPnlDelta,
      cash,
      posQty: position.qty,
      avg: position.avgPrice,
      equityValue: marked,
    });
  }

  await reconcile(account, cash, position, orderIds);
}

/**
 * Reconciles from the database, not from memory.
 *
 * `positions` keeps closed rows at qty 0 with their realized P&L intact, so
 * summing that column is a valid total for the account. Fees come from the
 * fills. If those two numbers and the cash balance do not close the ledger,
 * something between the engine and the columns is wrong.
 */
async function reconcile(
  account: PaperAccount,
  engineCash: string,
  enginePosition: PositionState,
  orderIds: string[],
): Promise<void> {
  const stored = await getAccount(account.id);
  if (!stored) throw new Error("account disappeared");

  const positions = await listPositions(account.id);
  const fills = await listFillsForOrders(orderIds);

  const fees = fills.reduce((total, f) => total.plus(dec(f.fee)), dec(0));
  const realized = positions.reduce((total, p) => total.plus(dec(p.realizedPnl)), dec(0));
  const flat = positions.every((p) => dec(p.qty).isZero());

  const expected = dec(stored.startingBalance).plus(realized).minus(fees);
  const ok = flat && expected.eq(dec(stored.cashBalance));

  console.log("\nread back from postgres");
  console.log(`  cash            ${stored.cashBalance}`);
  console.log(`  starting        ${stored.startingBalance}`);
  console.log(`  realized        ${usd(realized)}`);
  console.log(`  fees            ${usd(fees)}`);
  console.log(`  positions       ${positions.length} (${flat ? "all flat" : "still open"})`);
  console.log(`  fills           ${fills.length}`);
  console.log(
    `\n${ok ? "✓" : "✗"} ledger reconciles: cash ${stored.cashBalance} == ` +
      `${stored.startingBalance} + ${usd(realized)} realized - ${usd(fees)} fees`,
  );

  // The engine's own arithmetic has to survive the round trip through numeric
  // columns unchanged. A mismatch here means a column is narrower than the
  // engine assumes, or the RPC rewrote something.
  assertSame("persisted cash vs engine cash", stored.cashBalance, engineCash);
  assertSame("persisted qty vs engine qty", String(positions[0]?.qty ?? "0"), enginePosition.qty);
  if (positions[0]) {
    assertSame("persisted avg vs engine avg", positions[0].avgPrice, enginePosition.avgPrice);
  }

  if (!ok) process.exitCode = 1;
}

async function isPristine(account: PaperAccount): Promise<boolean> {
  if (!dec(account.cashBalance).eq(dec(account.startingBalance))) return false;
  const positions = await listPositions(account.id);
  return positions.every((p) => dec(p.qty).isZero());
}

async function currentPosition(accountId: string, assetId: string): Promise<PositionState> {
  const row = await getPosition(accountId, assetId);
  if (!row) return { qty: "0", avgPrice: "0", realizedPnl: "0" };
  return { qty: row.qty, avgPrice: row.avgPrice, realizedPnl: row.realizedPnl };
}

function computeFillFor(
  account: PaperAccount,
  step: Step,
  mark: string,
  size: ReturnType<typeof dec>,
) {
  return computeFill({
    midPrice: mark,
    side: step.side,
    qty: roundQty(size),
    slippageBps: account.slippageBps,
    feeBps: account.feeBps,
  });
}

function stepSize(step: Step, mark: string, position: PositionState) {
  if (step.closeAll) return dec(position.qty).abs();

  const slipped =
    step.side === "buy"
      ? dec(mark).mul(dec(1).plus(dec(SLIPPAGE_FRACTION)))
      : dec(mark).mul(dec(1).minus(dec(SLIPPAGE_FRACTION)));

  return dec(step.notionalUsd ?? "0").div(slipped);
}

const SLIPPAGE_FRACTION = "0.001"; // 10 bps

function assertSame(what: string, actual: string, expected: string): void {
  if (!dec(actual).eq(dec(expected))) {
    throw new Error(`${what}: postgres has ${actual}, engine said ${expected}`);
  }
}

async function resolveUserId(): Promise<string> {
  if (args.userId) return args.userId;

  if (args.email) {
    const rows = await select<{ id: string }>("profiles", {
      select: "id",
      filters: { email: `eq.${args.email.trim().toLowerCase()}` },
      limit: 1,
    });
    const row = rows[0];
    if (!row) throw new Error(`no profile for ${args.email}. Sign in once first.`);
    return row.id;
  }

  const rows = await select<{ id: string; email: string | null }>("profiles", {
    select: "id,email",
    query: { order: "created_at.desc" },
    limit: 2,
  });

  if (rows.length === 0) {
    throw new Error(
      "no users yet. Sign in at http://localhost:3000/login to create one, " +
        "or pass --user-id.",
    );
  }
  if (rows.length > 1) {
    const list = rows.map((r) => `    ${r.id}  ${r.email ?? "(no email)"}`).join("\n");
    throw new Error(
      `more than one user exists, so pick one explicitly:\n${list}\n\n` +
        `  node scripts/paper-db-session.ts --user-id <uuid> --reset\n` +
        `  node scripts/paper-db-session.ts --email <address> --reset\n\n` +
        `(full list: node scripts/paper-db-session.ts --list)`,
    );
  }
  const only = rows[0];
  if (!only) throw new Error("unreachable");
  console.log(`using the only profile: ${only.id} ${only.email ?? ""}`);
  return only.id;
}

async function listProfiles(): Promise<void> {
  const rows = await select<{ id: string; email: string | null; created_at: string }>(
    "profiles",
    { select: "id,email,created_at", query: { order: "created_at.desc" } },
  );

  if (rows.length === 0) {
    console.log("no profiles. Sign in at http://localhost:3000/login first.");
    return;
  }

  console.log(`${rows.length} profile(s):\n`);
  for (const row of rows) {
    console.log(`  ${row.id}  ${(row.email ?? "(no email)").padEnd(30)} ${row.created_at}`);
  }
}

function header(): void {
  console.log(
    [
      "step".padEnd(30),
      "side".padEnd(5),
      "mark".padStart(12),
      "fill".padStart(14),
      "qty".padStart(14),
      "fee".padStart(9),
      "realized".padStart(10),
      "cash".padStart(15),
      "position".padStart(14),
      "avg".padStart(14),
    ].join(" "),
  );
  console.log("-".repeat(155));
}

function row(r: {
  step: string;
  side: string;
  mark: string;
  fillPrice: string;
  qty: string;
  fee: string;
  realized: string;
  cash: string;
  posQty: string;
  avg: string;
  equityValue: string;
}): void {
  console.log(
    [
      r.step.padEnd(30),
      r.side.padEnd(5),
      r.mark.padStart(12),
      r.fillPrice.padStart(14),
      fmt(r.qty, 6).padStart(14),
      fmt(r.fee, 4).padStart(9),
      fmt(r.realized, 2).padStart(10),
      fmt(r.cash, 2).padStart(15),
      fmt(r.posQty, 6).padStart(14),
      fmt(r.avg, 2).padStart(14),
    ].join(" "),
  );
  console.log(`  equity ${r.equityValue}`);
}

/** Display rounding, on Decimal rather than Number: this file is no exception. */
function fmt(value: string, dp: number): string {
  return dec(value).toDecimalPlaces(dp).toFixed();
}

function parseArgs(argv: string[]): Args {
  const out: Args = { reset: false, list: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--user-id") out.userId = argv[++i];
    else if (arg === "--email") out.email = argv[++i];
    else if (arg === "--symbol") out.symbol = argv[++i];
    else if (arg === "--reset") out.reset = true;
    else if (arg === "--list") out.list = true;
  }
  return out;
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  // Exit code rather than process.exit(): a hard exit while undici's keep-alive
  // sockets are still open trips a libuv assertion on Windows. Setting the code
  // and letting the loop drain is the difference between a clean failure and a
  // scary one.
  process.exitCode = 1;
});
