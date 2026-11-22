/**
 * The paper order pipeline: validate, record, decide, fill.
 *
 * This is the only module that turns an agent's intent into a fill. It is
 * deliberately a sequence of small, ordered steps, because each one is a place
 * the trade can be refused for a reason worth reporting:
 *
 *   1. Resolve the account and the asset (symbol is not unique, so never guess).
 *   2. Validate the order shape before writing anything.
 *   3. Record the order with an idempotency key, so a retry cannot double-fill.
 *   4. Ask the market whether a resting order should trigger.
 *   5. Compute the fill with the engine, then apply it atomically in Postgres.
 *
 * The arithmetic is all `@kivyr/engine`; the columns are all `./store.ts`. This
 * file only decides the order of the steps and what to do when one fails.
 */
import { randomUUID } from "node:crypto";
import {
  EngineError,
  applyFillToAccount,
  computeFill,
  dec,
  equity,
  isTriggered,
  qty as roundQty,
  type OrderSide,
  type OrderType,
  type PositionState,
} from "@kivyr/engine";
import { DbError } from "../db/client.ts";
import { getPrice } from "../prices/service.ts";
import {
  cancelOrder,
  createOrder,
  executeFill,
  findAsset,
  getAccount,
  getAccountByUser,
  getAssetById,
  getPosition,
  getSession,
  listPendingOrders,
  rejectOrder,
  type AssetRow,
  type PaperAccount,
} from "./store.ts";

/** A user-facing refusal, distinct from a bug. Carries a stable `code`. */
export class PaperError extends Error {
  readonly code: string;
  readonly detail: Record<string, string>;

  constructor(code: string, message: string, detail: Record<string, string> = {}) {
    super(message);
    this.name = "PaperError";
    this.code = code;
    this.detail = detail;
  }

  toJSON(): { code: string; message: string } & Record<string, string> {
    return { code: this.code, message: this.message, ...this.detail };
  }
}

export interface PlacePaperOrderInput {
  userId: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  /** Positive decimal string. Rounded to the column width before recording. */
  qty: string;
  limitPrice?: string | null;
  stopPrice?: string | null;
  /** Reuse the same key to make a retry idempotent. Generated when absent. */
  idempotencyKey?: string;
  sessionId?: string | null;
  /** Narrow an ambiguous symbol (a perp SOL vs a spot SOL). */
  assetType?: "spot" | "perp";
}

/**
 * The result of any order attempt.
 *
 * One shape for every outcome rather than a union, because an agent benefits
 * more from a stable set of fields it can log than from having to narrow a
 * discriminated union across a language boundary. `status` says what happened;
 * the rest is populated as far as it got.
 */
export interface PaperOrderResult {
  orderId: string;
  status: "filled" | "pending" | "rejected" | "canceled" | "expired";
  /** True when the idempotency key resolved to an order that already existed. */
  duplicate: boolean;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty: string;
  midPrice?: string;
  fillPrice?: string;
  fee?: string;
  cash?: string;
  positionQty?: string;
  avgPrice?: string;
  realizedDelta?: string;
  equity?: string;
  /** Machine-readable refusal, e.g. `{ code: "INSUFFICIENT_CASH", ... }`. */
  rejection?: unknown;
  message?: string;
}

/**
 * Places a paper order and, if it is marketable, fills it on the spot.
 *
 * A market order fills in this call. A limit or stop order that the current mark
 * has not triggered is recorded as `pending` and left for `sweepPendingOrders`
 * (or the next lazy evaluation) to pick up.
 */
export async function placePaperOrder(input: PlacePaperOrderInput): Promise<PaperOrderResult> {
  const account = await getAccountByUser(input.userId);
  if (!account) {
    throw new PaperError(
      "ACCOUNT_NOT_FOUND",
      "This user has no paper account. The signup trigger creates one; if this " +
        "persists, migration 0007 has not been applied.",
    );
  }

  const asset = await findAsset(input.symbol, input.assetType ? { type: input.assetType } : {});
  if (!asset) {
    throw new PaperError("UNKNOWN_SYMBOL", `No asset named ${input.symbol} in the catalog.`, {
      symbol: input.symbol,
    });
  }

  validateOrder(input);

  if (input.sessionId) {
    const session = await getSession(input.sessionId);
    if (!session || session.accountId !== account.id) {
      throw new PaperError("SESSION_NOT_FOUND", "That session does not belong to this account.", {
        sessionId: input.sessionId,
      });
    }
    if (session.status !== "active") {
      throw new PaperError("SESSION_ENDED", `Session ${input.sessionId} is ${session.status}.`, {
        sessionId: input.sessionId,
      });
    }
  }

  const qty = roundQty(dec(input.qty));

  const order = await createOrder({
    accountId: account.id,
    sessionId: input.sessionId ?? null,
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
    assetId: asset.id,
    symbol: asset.symbol,
    side: input.side,
    type: input.type,
    qty,
    limitPrice: input.limitPrice ?? null,
    stopPrice: input.stopPrice ?? null,
    slippageBps: account.slippageBps,
    feeBps: account.feeBps,
  });

  const base: PaperOrderResult = {
    orderId: order.id,
    status: "pending",
    duplicate: false,
    symbol: asset.symbol,
    side: input.side,
    type: input.type,
    qty,
  };

  // A retried request resolves to an order that already ran. Report what it
  // is; re-filling it would be exactly the bug idempotency exists to prevent.
  if (order.status !== "pending") {
    return { ...base, status: terminalStatus(order.status), duplicate: true };
  }

  return evaluateOrder({
    account,
    asset,
    orderId: order.id,
    side: input.side,
    type: input.type,
    qty,
    limitPrice: input.limitPrice ?? null,
    stopPrice: input.stopPrice ?? null,
    slippageBps: account.slippageBps,
    feeBps: account.feeBps,
    sessionId: input.sessionId ?? null,
    base,
  });
}

export interface CancelPaperOrderResult {
  orderId: string;
  canceled: boolean;
}

export async function cancelPaperOrder(
  userId: string,
  orderId: string,
): Promise<CancelPaperOrderResult> {
  const account = await getAccountByUser(userId);
  if (!account) throw new PaperError("ACCOUNT_NOT_FOUND", "This user has no paper account.");

  const canceled = await cancelOrder(orderId, account.id);
  if (!canceled) {
    throw new PaperError(
      "ORDER_NOT_CANCELABLE",
      "That order does not exist, is not yours, or is no longer pending.",
      { orderId },
    );
  }
  return { orderId, canceled: true };
}

export interface SweepResult {
  swept: number;
  filled: number;
  pending: number;
  rejected: number;
  orders: PaperOrderResult[];
}

/**
 * Re-evaluates every resting order against the current mark.
 *
 * This is the lazy half of the scheduler: the API calls it before answering a
 * portfolio read, so a limit order fills when the user looks at the app rather
 * than waiting for the worker. Failures are per-order, never global — one
 * delisted asset must not stall the rest.
 */
export async function sweepPendingOrders(accountId: string): Promise<SweepResult> {
  const orders = await listPendingOrders(accountId);
  const result: SweepResult = { swept: orders.length, filled: 0, pending: 0, rejected: 0, orders: [] };

  for (const pending of orders) {
    try {
      const asset = await getAssetById(pending.assetId);
      if (!asset) {
        result.rejected += 1;
        continue;
      }

      const account = await getAccount(accountId);
      if (!account) break;

      const outcome = await evaluateOrder({
        account,
        asset,
        orderId: pending.id,
        side: pending.side,
        type: pending.type,
        qty: pending.qty,
        limitPrice: pending.limitPrice,
        stopPrice: pending.stopPrice,
        slippageBps: pending.slippageBps,
        feeBps: pending.feeBps,
        sessionId: pending.sessionId,
        base: {
          orderId: pending.id,
          status: "pending",
          duplicate: false,
          symbol: pending.symbol,
          side: pending.side,
          type: pending.type,
          qty: pending.qty,
        },
      });

      if (outcome.status === "filled") result.filled += 1;
      else if (outcome.status === "rejected" || outcome.status === "expired") result.rejected += 1;
      else result.pending += 1;

      // Only report orders that actually changed state; an untouched resting
      // order is noise in the caller's log.
      if (outcome.status !== "pending") result.orders.push(outcome);
    } catch {
      // A price outage or a transient DB error leaves the order resting. The
      // next sweep tries again; nothing is lost.
      result.pending += 1;
    }
  }

  return result;
}

interface EvaluateInput {
  account: PaperAccount;
  asset: AssetRow;
  orderId: string;
  side: OrderSide;
  type: OrderType;
  qty: string;
  limitPrice: string | null;
  stopPrice: string | null;
  slippageBps: number;
  feeBps: number;
  sessionId: string | null;
  base: PaperOrderResult;
}

/**
 * The shared second half of both entry points: is it triggered, and if so, fill.
 */
async function evaluateOrder(input: EvaluateInput): Promise<PaperOrderResult> {
  const mark = await getPrice(input.asset.symbol, input.asset.type === "perp" ? "perp" : "spot");

  const triggered = isTriggered(
    { side: input.side, type: input.type, limitPrice: input.limitPrice, stopPrice: input.stopPrice },
    mark.price,
  );
  if (!triggered) {
    return { ...input.base, status: "pending", midPrice: mark.price };
  }

  try {
    return await fillWithRetry(input, mark.price);
  } catch (error) {
    if (error instanceof EngineError) {
      await rejectOrder(input.orderId, error.toJSON());
      return {
        ...input.base,
        status: "rejected",
        midPrice: mark.price,
        rejection: error.toJSON(),
        message: error.message,
      };
    }
    throw error;
  }
}

/**
 * Fills once, and once more if Postgres reports the snapshot moved under us.
 *
 * `paper_execute_fill` rejects a fill whose `expected_cash` / `expected_qty` no
 * longer match, which is the correct behaviour: the engine's arithmetic must be
 * applied to the state that is actually there. A single retry, with a fresh
 * read, resolves the ordinary race without spinning.
 */
async function fillWithRetry(input: EvaluateInput, markPrice: string): Promise<PaperOrderResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const account = await getAccount(input.account.id);
    if (!account) throw new PaperError("ACCOUNT_NOT_FOUND", "The paper account vanished mid-fill.");

    const position = await currentPosition(account.id, input.asset.id);

    const fill = computeFill({
      midPrice: markPrice,
      side: input.side,
      qty: input.qty,
      slippageBps: input.slippageBps,
      feeBps: input.feeBps,
    });

    const change = applyFillToAccount({
      cash: account.cashBalance,
      position,
      fill: { side: input.side, qty: fill.qty, price: fill.fillPrice, fee: fill.fee },
    });

    const marked = equity(change.cash, [{ position: change.position, markPrice }]);

    try {
      const result = await executeFill({
        accountId: account.id,
        orderId: input.orderId,
        assetId: input.asset.id,
        symbol: input.asset.symbol,
        midPrice: markPrice,
        fillPrice: fill.fillPrice,
        qty: fill.qty,
        fee: fill.fee,
        expectedCash: account.cashBalance,
        expectedQty: position.qty,
        newCash: change.cash,
        newQty: change.position.qty,
        newAvgPrice: change.position.avgPrice,
        newRealizedPnl: change.position.realizedPnl,
        realizedDelta: change.positionChange.realizedPnlDelta,
        sessionId: input.sessionId,
        equity: marked,
      });

      if (!result.filled) {
        // Someone else filled this order between our read and our write.
        return { ...input.base, status: "filled", duplicate: true, midPrice: markPrice };
      }

      return {
        ...input.base,
        status: "filled",
        midPrice: markPrice,
        fillPrice: fill.fillPrice,
        fee: fill.fee,
        cash: change.cash,
        positionQty: change.position.qty,
        avgPrice: change.position.avgPrice,
        realizedDelta: change.positionChange.realizedPnlDelta,
        equity: marked,
      };
    } catch (error) {
      if (attempt === 0 && isStaleSnapshot(error)) continue;
      throw error;
    }
  }

  throw new PaperError("FILL_CONTENDED", "The account kept changing under the fill; try again.");
}

/** Postgres raised `STALE_ACCOUNT` / `STALE_POSITION` from the RPC. */
function isStaleSnapshot(error: unknown): boolean {
  if (!(error instanceof DbError)) return false;
  return error.message.includes("STALE_ACCOUNT") || error.message.includes("STALE_POSITION");
}

/** The order's stored status, as the result vocabulary spells it. */
function terminalStatus(
  status: "pending" | "filled" | "canceled" | "rejected" | "expired",
): PaperOrderResult["status"] {
  return status;
}

async function currentPosition(accountId: string, assetId: string): Promise<PositionState> {
  const row = await getPosition(accountId, assetId);
  if (!row) return { qty: "0", avgPrice: "0", realizedPnl: "0" };
  return { qty: row.qty, avgPrice: row.avgPrice, realizedPnl: row.realizedPnl };
}

/**
 * Shape checks that must happen before an order row exists.
 *
 * A market order's quantity is re-checked by the engine at fill time, but a
 * resting order is never priced until it triggers, so the invalid cases have to
 * be caught here or they linger in the table.
 */
function validateOrder(input: PlacePaperOrderInput): void {
  const size = dec(input.qty);
  if (!size.isFinite() || size.lte(0)) {
    throw new PaperError("INVALID_QTY", "Quantity must be a positive number.", {
      qty: input.qty,
    });
  }

  if (input.type === "limit") {
    if (input.limitPrice == null || input.limitPrice === "") {
      throw new PaperError("MISSING_LIMIT_PRICE", "A limit order needs a limit price.");
    }
    if (!dec(input.limitPrice).isFinite() || dec(input.limitPrice).lte(0)) {
      throw new PaperError("INVALID_PRICE", "Limit price must be positive.", {
        limitPrice: input.limitPrice,
      });
    }
  }

  if (input.type === "stop") {
    if (input.stopPrice == null || input.stopPrice === "") {
      throw new PaperError("MISSING_STOP_PRICE", "A stop order needs a stop price.");
    }
    if (!dec(input.stopPrice).isFinite() || dec(input.stopPrice).lte(0)) {
      throw new PaperError("INVALID_PRICE", "Stop price must be positive.", {
        stopPrice: input.stopPrice,
      });
    }
  }
}
