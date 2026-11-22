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
  /** P&L booked by *this* fill. Zero when it only opens or adds. */
  realizedDelta: string;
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

/** The shape PostgREST actually returns. Snake case, unlike `PositionRow`. */
interface PositionDbRow {
  account_id: string;
  asset_id: string;
  symbol: string;
  qty: string;
  avg_price: string;
  realized_pnl: string;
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
  const rows = await select<PositionDbRow>("positions", {
    select: POSITION_COLUMNS,
    filters: { account_id: `eq.${accountId}`, asset_id: `eq.${assetId}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toPosition(row) : null;
}

export async function listPositions(accountId: string): Promise<PositionRow[]> {
  const rows = await select<PositionDbRow>("positions", {
    select: POSITION_COLUMNS,
    filters: { account_id: `eq.${accountId}` },
  });
  return rows.map(toPosition);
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
 * Any asset in the catalog, not just the live-tradeable ones.
 *
 * Paper trading is real market data with fake money, so a paper user may trade
 * an asset that could never go live (a CeFi-only listing, a market-only perp).
 * The ordering still puts a live defi spot listing first, so the common case
 * resolves to the same asset the live path would pick.
 */
export async function findAsset(
  symbol: string,
  options: { type?: "spot" | "perp" } = {},
): Promise<AssetRow | null> {
  const filters: Filters = { symbol: `eq.${symbol.toUpperCase()}` };
  if (options.type) filters.type = `eq.${options.type}`;

  const rows = await select<{
    id: string;
    symbol: string;
    type: "spot" | "perp";
    venue: "defi" | "cefi";
    market_data_asset_id: string | null;
  }>("assets", {
    select: "id,symbol,type,venue,market_data_asset_id,live_supported",
    filters,
    query: { order: "live_supported.desc,venue.asc,type.desc" },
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
 * Cancels a resting order.
 *
 * Returns false when nothing was canceled: either the order is not this
 * account's, or it has already filled or been canceled. The caller does not get
 * to cancel a trade that already happened, so the conditional update is the
 * whole check — no read-then-write race.
 */
export async function cancelOrder(orderId: string, accountId: string): Promise<boolean> {
  const rows = await update<{ id: string }>(
    "paper_orders",
    { id: `eq.${orderId}`, account_id: `eq.${accountId}`, status: "eq.pending" },
    { status: "canceled" },
  );
  return rows.length > 0;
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
    p_realized_delta: input.realizedDelta,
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
  realizedPnl: string;
}

/** Fees booked against a set of orders, for reconciliation. */
export async function listFillsForOrders(orderIds: string[]): Promise<FillRow[]> {
  if (orderIds.length === 0) return [];

  const rows = await select<{ order_id: string; fee: string; realized_pnl: string }>("paper_fills", {
    select: "order_id,fee::text,realized_pnl::text",
    filters: { order_id: `in.(${orderIds.join(",")})` },
  });
  return rows.map((row) => ({
    orderId: row.order_id,
    fee: row.fee,
    realizedPnl: row.realized_pnl,
  }));
}

export interface PendingOrderRow {
  id: string;
  assetId: string;
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop";
  qty: string;
  limitPrice: string | null;
  stopPrice: string | null;
  slippageBps: number;
  feeBps: number;
  sessionId: string | null;
}

/** Orders waiting for the market: what the lazy evaluator walks each read. */
export async function listPendingOrders(accountId: string): Promise<PendingOrderRow[]> {
  const rows = await select<{
    id: string;
    asset_id: string;
    symbol: string;
    side: "buy" | "sell";
    type: "market" | "limit" | "stop";
    qty: string;
    limit_price: string | null;
    stop_price: string | null;
    slippage_bps: number;
    fee_bps: number;
    session_id: string | null;
  }>("paper_orders", {
    select:
      "id,asset_id,symbol,side,type,qty::text,limit_price::text,stop_price::text," +
      "slippage_bps,fee_bps,session_id",
    filters: { account_id: `eq.${accountId}`, status: "eq.pending" },
    query: { order: "created_at.asc" },
  });

  return rows.map((row) => ({
    id: row.id,
    assetId: row.asset_id,
    symbol: row.symbol,
    side: row.side,
    type: row.type,
    qty: row.qty,
    limitPrice: row.limit_price,
    stopPrice: row.stop_price,
    slippageBps: row.slippage_bps,
    feeBps: row.fee_bps,
    sessionId: row.session_id,
  }));
}

/** One row of the catalog as an agent needs to see it. */
export interface AssetListRow {
  id: string;
  symbol: string;
  name: string;
  type: "spot" | "perp";
  venue: "defi" | "cefi";
  assetClass: "crypto" | "stock";
  liveSupported: boolean;
  beta: boolean;
  orderTypes: string[];
}

/**
 * Searches the catalog.
 *
 * `liveSupported` and `beta` are independent flags, and both are returned:
 * `liveSupported` is whether True Markets can actually trade it, `beta` is only
 * an advisory label for perps and memecoins. Conflating them would tell an agent
 * a memecoin is untradeable when it is not.
 */
export async function listAssets(
  options: { kind?: "spot" | "perp"; query?: string; liveOnly?: boolean; betaOnly?: boolean; limit?: number } = {},
): Promise<AssetListRow[]> {
  const filters: Filters = {};
  if (options.kind) filters.type = `eq.${options.kind}`;
  if (options.liveOnly) filters.live_supported = "eq.true";
  if (options.betaOnly) filters.beta = "eq.true";

  const term = options.query?.trim();
  if (term) {
    // Escape PostgREST's wildcard syntax inside the user's term.
    const safe = term.replace(/[%,()*]/g, "");
    filters.or = `(symbol.ilike.*${safe}*,name.ilike.*${safe}*)`;
  }

  const rows = await select<{
    id: string;
    symbol: string;
    name: string;
    type: "spot" | "perp";
    venue: "defi" | "cefi";
    asset_class: "crypto" | "stock";
    live_supported: boolean;
    beta: boolean;
    order_types: string[];
  }>("assets", {
    select:
      "id,symbol,name,type,venue,asset_class,live_supported,beta,order_types",
    filters,
    query: { order: "live_supported.desc,symbol.asc" },
    limit: options.limit ?? 50,
  });

  return rows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    type: row.type,
    venue: row.venue,
    assetClass: row.asset_class,
    liveSupported: row.live_supported,
    beta: row.beta,
    orderTypes: row.order_types,
  })).sort((a, b) => {
    // A name search for "SOL" should not bury SOL under "Solayer" and
    // "Penguin Solutions". Exact symbol, then symbol prefix, then the rest.
    const delta = rank(b, term) - rank(a, term);
    if (delta !== 0) return delta;
    if (a.liveSupported !== b.liveSupported) return a.liveSupported ? -1 : 1;
    return a.symbol.localeCompare(b.symbol);
  });
}

function rank(asset: AssetListRow, term: string | undefined): number {
  if (!term) return 0;
  const wanted = term.toUpperCase();
  const symbol = asset.symbol.toUpperCase();
  if (symbol === wanted) return 3;
  if (symbol.startsWith(wanted)) return 2;
  if (symbol.includes(wanted)) return 1;
  return 0;
}

export async function getAssetById(id: string): Promise<AssetRow | null> {
  const rows = await select<{
    id: string;
    symbol: string;
    type: "spot" | "perp";
    venue: "defi" | "cefi";
    market_data_asset_id: string | null;
  }>("assets", {
    select: "id,symbol,type,venue,market_data_asset_id",
    filters: { id: `eq.${id}` },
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

export interface EquitySnapshotRow {
  ts: string;
  equity: string;
  cash: string;
}

export async function listEquitySnapshots(
  accountId: string,
  options: { sessionId?: string | null; limit?: number } = {},
): Promise<EquitySnapshotRow[]> {
  const filters: Filters = { account_id: `eq.${accountId}` };
  if (options.sessionId) filters.session_id = `eq.${options.sessionId}`;

  const rows = await select<{ ts: string; equity: string; cash: string }>("equity_snapshots", {
    select: "ts,equity::text,cash::text",
    filters,
    query: { order: "ts.asc" },
    limit: options.limit,
  });
  return rows;
}

/** Appends a point to the equity curve. */
export async function insertEquitySnapshot(input: {
  accountId: string;
  sessionId: string | null;
  equity: string;
  cash: string;
}): Promise<void> {
  await insert("equity_snapshots", {
    account_id: input.accountId,
    session_id: input.sessionId,
    equity: input.equity,
    cash: input.cash,
  });
}

/** Fills belonging to one session, for the report's win/loss tally. */
export async function listSessionFills(
  sessionId: string,
): Promise<Array<{ fee: string; realizedPnl: string }>> {
  const orders = await select<{ id: string }>("paper_orders", {
    select: "id",
    filters: { session_id: `eq.${sessionId}` },
  });
  if (orders.length === 0) return [];

  const ids = orders.map((o) => o.id);
  const rows = await select<{ fee: string; realized_pnl: string }>("paper_fills", {
    select: "fee::text,realized_pnl::text",
    filters: { order_id: `in.(${ids.join(",")})` },
    query: { order: "filled_at.asc" },
  });
  return rows.map((row) => ({ fee: row.fee, realizedPnl: row.realized_pnl }));
}

export interface SessionRow {
  id: string;
  accountId: string;
  status: "active" | "ended" | "expired";
  startedAt: string;
  endsAt: string;
  startingEquity: string | null;
  report: unknown;
}

const SESSION_COLUMNS = "id,account_id,status,started_at,ends_at,starting_equity::text,report";

interface SessionDbRow {
  id: string;
  account_id: string;
  status: "active" | "ended" | "expired";
  started_at: string;
  ends_at: string;
  starting_equity: string | null;
  report: unknown;
}

export async function createSession(input: {
  accountId: string;
  durationMinutes: number;
  startingEquity: string;
  skillId?: string | null;
  agentTokenId?: string | null;
}): Promise<SessionRow> {
  const startedAt = new Date();
  const endsAt = new Date(startedAt.getTime() + input.durationMinutes * 60_000);

  const rows = await insert<SessionDbRow>("sessions", {
    account_id: input.accountId,
    status: "active",
    started_at: startedAt.toISOString(),
    ends_at: endsAt.toISOString(),
    starting_equity: input.startingEquity,
    skill_id: input.skillId ?? null,
    agent_token_id: input.agentTokenId ?? null,
  });

  const row = rows[0];
  if (!row) throw new DbError(500, null, "session insert returned no row", null, null);
  return toSession(row);
}

export async function getSession(sessionId: string): Promise<SessionRow | null> {
  const rows = await select<SessionDbRow>("sessions", {
    select: SESSION_COLUMNS,
    filters: { id: `eq.${sessionId}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toSession(row) : null;
}

export async function endSession(sessionId: string, report: unknown): Promise<void> {
  await update("sessions", { id: `eq.${sessionId}` }, {
    status: "ended",
    ended_at: new Date().toISOString(),
    report,
  });
}

export interface WorkerAccount {
  id: string;
  userId: string;
  /** The account's active session, when one is running. */
  sessionId: string | null;
}

/**
 * Accounts worth a snapshot on this tick: those with an active session and those
 * holding an open position. Everything else is flat and idle, and writing a
 * point for it would grow the table without adding anything to the curve.
 */
export async function listWorkerAccounts(): Promise<WorkerAccount[]> {
  const [sessions, positions] = await Promise.all([
    select<{ id: string; account_id: string }>("sessions", {
      select: "id,account_id",
      filters: { status: "eq.active" },
      // Latest first, so the first active session seen per account is the newest.
      query: { order: "started_at.desc" },
    }),
    select<{ account_id: string }>("positions", {
      select: "account_id",
      filters: { qty: "neq.0" },
    }),
  ]);

  const sessionByAccount = new Map<string, string>();
  const accountIds = new Set<string>();
  for (const row of sessions) {
    if (!sessionByAccount.has(row.account_id)) sessionByAccount.set(row.account_id, row.id);
    accountIds.add(row.account_id);
  }
  for (const row of positions) accountIds.add(row.account_id);
  if (accountIds.size === 0) return [];

  const ids = [...accountIds];
  const accounts = await select<{ id: string; user_id: string }>("paper_accounts", {
    select: "id,user_id",
    filters: { id: `in.(${ids.join(",")})` },
  });

  return accounts.map((row) => ({
    id: row.id,
    userId: row.user_id,
    sessionId: sessionByAccount.get(row.id) ?? null,
  }));
}

/** Sessions whose `ends_at` has passed but whose status is still `active`. */
export async function listOverdueSessions(
  nowIso: string,
): Promise<Array<{ id: string; accountId: string }>> {
  const rows = await select<{ id: string; account_id: string }>("sessions", {
    select: "id,account_id",
    filters: { status: "eq.active", ends_at: `lte.${nowIso}` },
    query: { order: "ends_at.asc" },
  });
  return rows.map((row) => ({ id: row.id, accountId: row.account_id }));
}

function toSession(row: SessionDbRow): SessionRow {
  return {
    id: row.id,
    accountId: row.account_id,
    status: row.status,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    startingEquity: row.starting_equity,
    report: row.report,
  };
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

/**
 * Every read maps explicitly rather than assuming the wire shape matches the
 * domain shape. They differ: the columns are snake_case and the API's types are
 * camelCase. Asserting they were the same quietly produced `undefined` for
 * `avgPrice` and `realizedPnl`, which surfaced only as a Decimal error deep in
 * reconciliation.
 */
function toPosition(row: PositionDbRow): PositionRow {
  return {
    accountId: row.account_id,
    assetId: row.asset_id,
    symbol: row.symbol,
    qty: row.qty,
    avgPrice: row.avg_price,
    realizedPnl: row.realized_pnl,
  };
}
