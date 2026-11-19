/**
 * The persistence layer for paper trading.
 *
 * Every read and write of paper state goes through here. The engine computes;
 * this module stores. Keeping the two apart is what lets the engine stay pure
 * and unit tested, and it means the column names appear in exactly one file.
 *
 * Numbers arrive as strings because every numeric column is selected with
 * `::text`. See `../db/client.ts` for why that is not optional.
 */
import { select, insert, update, remove, rpc, DbError, type Filters } from "../db/client.ts";

export interface PaperAccount {
  id: string;
  userId: string;
  cashBalance: string;
  startingBalance: string;
  slippageBps: number;
  feeBps: number;
}

export interface PositionRow {
  accountId: string;
  assetId: string;
  symbol: string;
  /** Signed: positive is long, negative is short. */
  qty: string;
  avgPrice: string;
  realizedPnl: string;
}

export interface AssetRow {
  id: string;
  symbol: string;
  type: "spot" | "perp";
  venue: "defi" | "cefi";
  marketDataAssetId: string | null;
}

export interface OrderInput {
  accountId: string;
  sessionId: string | null;
  idempotencyKey: string;
  assetId: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop";
  qty: string;
  limitPrice?: string | null;
  stopPrice?: string | null;
  slippageBps: number;
  feeBps: number;
}

export interface OrderRow {
  id: string;
  accountId: string;
  status: "pending" | "filled" | "canceled" | "rejected" | "expired";
}

export interface ExecuteFillInput {
  accountId: string;
  orderId: string;
  assetId: string;
  symbol: string;
  midPrice: string;
  fillPrice: string;
  qty: string;
  fee: string;
  /** The cash and position the caller computed from. */
  expectedCash: string;
  expectedQty: string;
  /** The result of applying the fill. */
  newCash: string;
  newQty: string;
  newAvgPrice: string;
  newRealizedPnl: string;
  sessionId: string | null;
  equity: string;
}

export interface ExecuteFillResult {
  filled: boolean;
  reason: string | null;
  cash: string;
  qty: string;
  avgPrice: string | null;
  realizedPnl: string | null;
}

const ACCOUNT_COLUMNS =
  "id,user_id,cash_balance::text,starting_balance::text,slippage_bps,fee_bps";
const POSITION_COLUMNS = "account_id,asset_id,symbol,qty::text,avg_price::text,realized_pnl::text";

interface AccountRow {
  id: string;
  user_id: string;
  cash_balance: string;
  starting_balance: string;
  slippage_bps: number;
  fee_bps: number;
}

export async function getAccountByUser(userId: string): Promise<PaperAccount | null> {
  const rows = await select<AccountRow>("paper_accounts", {
    select: ACCOUNT_COLUMNS,
    filters: { user_id: `eq.${userId}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toAccount(row) : null;
}

export async function getAccount(accountId: string): Promise<PaperAccount | null> {
  const rows = await select<AccountRow>("paper_accounts", {
    select: ACCOUNT_COLUMNS,
    filters: { id: `eq.${accountId}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toAccount(row) : null;
}

export async function getPosition(
  accountId: string,
  assetId: string,
): Promise<PositionRow | null> {
  const rows = await select<PositionRow>("positions", {
    select: POSITION_COLUMNS,
    filters: { account_id: `eq.${accountId}`, asset_id: `eq.${assetId}` },
    limit: 1,
  });
  return rows[0] ?? null;
}

export async function listPositions(accountId: string): Promise<PositionRow[]> {
  return select<PositionRow>("positions", {
    select: POSITION_COLUMNS,
    filters: { account_id: `eq.${accountId}` },
  });
}

/**
 * Looks up a tradeable asset from the synced catalog, in the database rather
 * than from the live API.
 *
 * Ordering prefers a defi spot listing, which is the only kind True Markets
 * lets a program trade. `symbol` alone is not unique, so the filters matter.
 */
export async function findLiveAsset(
  symbol: string,
  options: { type?: "spot" | "perp" } = {},
): Promise<AssetRow | null> {
  const filters: Filters = {
    symbol: `eq.${symbol.toUpperCase()}`,
    live_supported: "eq.true",
    venue: "eq.defi",
  };
  if (options.type) filters.type = `eq.${options.type}`;

  const rows = await select<{
    id: string;
    symbol: string;
    type: "spot" | "perp";
    venue: "defi" | "cefi";
    market_data_asset_id: string | null;
  }>("assets", {
    select: "id,symbol,type,venue,market_data_asset_id",
    filters,
    query: { order: "type.desc" },
    limit: 1,
  });

  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    symbol: row.symbol,
    type: row.type,
    venue: row.venue,
    marketDataAssetId: row.market_data_asset_id,
  };
}

/**
 * Records an order before it fills.
 *
 * The order row is the idempotency anchor: a retried request with the same key
 * resolves to the same order instead of a second one, so a caller can never
 * place two fills from one intent.
 */
export async function createOrder(input: OrderInput): Promise<OrderRow> {
  const body = {
    account_id: input.accountId,
    session_id: input.sessionId,
    idempotency_key: input.idempotencyKey,
    asset_id: input.assetId,
    symbol: input.symbol,
    side: input.side,
    type: input.type,
    qty: input.qty,
    limit_price: input.limitPrice ?? null,
    stop_price: input.stopPrice ?? null,
    slippage_bps: input.slippageBps,
    fee_bps: input.feeBps,
  };

  try {
    const rows = await insert<{ id: string; account_id: string; status: OrderRow["status"] }>(
      "paper_orders",
      body,
    );
    const row = rows[0];
    if (!row) throw new DbError(500, null, "order insert returned no row", null, null);
    return { id: row.id, accountId: row.account_id, status: row.status };
  } catch (error) {
    // 23505: a previous attempt with this key already created the order. Hand
    // back what is there; whether it is still pending is the caller's problem.
    if (error instanceof DbError && error.code === "23505") {
      const existing = await getOrderByIdempotencyKey(input.accountId, input.idempotencyKey);
      if (existing) return existing;
    }
    throw error;
  }
}

export async function getOrderByIdempotencyKey(
  accountId: string,
  idempotencyKey: string,
): Promise<OrderRow | null> {
  const rows = await select<{ id: string; account_id: string; status: OrderRow["status"] }>(
    "paper_orders",
    {
      select: "id,account_id,status",
      filters: { account_id: `eq.${accountId}`, idempotency_key: `eq.${idempotencyKey}` },
      limit: 1,
    },
  );
  const row = rows[0];
  return row ? { id: row.id, accountId: row.account_id, status: row.status } : null;
}

/** Marks an order rejected with the engine's structured error. */
export async function rejectOrder(orderId: string, rejection: unknown): Promise<void> {
  await update("paper_orders", { id: `eq.${orderId}` }, {
    status: "rejected",
    rejection,
  });
}

/**
 * Applies a pre-computed fill.
 *
 * All of the interesting behaviour — the row lock, the staleness check, the
 * atomic write — lives in `public.paper_execute_fill`, deliberately: it has to
 * happen inside Postgres or it is not atomic at all.
 */
export async function executeFill(input: ExecuteFillInput): Promise<ExecuteFillResult> {
  return rpc<ExecuteFillResult>("paper_execute_fill", {
    p_account_id: input.accountId,
    p_order_id: input.orderId,
    p_asset_id: input.assetId,
    p_symbol: input.symbol,
    p_mid_price: input.midPrice,
    p_fill_price: input.fillPrice,
    p_qty: input.qty,
    p_fee: input.fee,
    p_expected_cash: input.expectedCash,
    p_expected_qty: input.expectedQty,
    p_new_cash: input.newCash,
    p_new_qty: input.newQty,
    p_new_avg_price: input.newAvgPrice,
    p_new_realized_pnl: input.newRealizedPnl,
    p_session_id: input.sessionId,
    p_equity: input.equity,
  });
}

/**
 * Wipes an account's paper history and restores its starting balance.
 *
 * Development only. Deleting the orders cascades to the fills, so the ledger
 * goes back to empty rather than to a half-deleted state.
 */
export async function resetPaperAccount(accountId: string): Promise<void> {
  const filters: Filters = { account_id: `eq.${accountId}` };
  await remove("equity_snapshots", filters);
  await remove("paper_orders", filters);
  await remove("positions", filters);
  await remove("sessions", filters);

  const account = await getAccount(accountId);
  if (!account) throw new Error(`paper account ${accountId} disappeared during reset`);

  await update("paper_accounts", { id: `eq.${accountId}` }, {
    cash_balance: account.startingBalance,
  });
}

export interface FillRow {
  orderId: string;
  fee: string;
}

/** Fees booked against a set of orders, for reconciliation. */
export async function listFillsForOrders(orderIds: string[]): Promise<FillRow[]> {
  if (orderIds.length === 0) return [];

  const rows = await select<{ order_id: string; fee: string }>("paper_fills", {
    select: "order_id,fee::text",
    filters: { order_id: `in.(${orderIds.join(",")})` },
  });
  return rows.map((row) => ({ orderId: row.order_id, fee: row.fee }));
}

function toAccount(row: AccountRow): PaperAccount {
  return {
    id: row.id,
    userId: row.user_id,
    cashBalance: row.cash_balance,
    startingBalance: row.starting_balance,
    slippageBps: row.slippage_bps,
    feeBps: row.fee_bps,
  };
}
