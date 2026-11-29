import "server-only";

import { createServerSupabase } from "@/lib/supabase/server";

/**
 * Read models for the dashboard, all from Supabase under RLS.
 *
 * No API call is involved: every select policy already restricts these tables to
 * the caller's own account, so the browser-session client is the correct
 * authority here. Numerics are selected with `::text` for the same reason the
 * API does it — PostgREST serialises `numeric` as a JSON number otherwise, and a
 * float is not a money type.
 *
 * The one thing not stored is a per-position mark. Equity is marked by the
 * worker into `equity_snapshots`; `marketValue` below is that snapshot's
 * equity minus its cash, which is the account's total mark at that instant.
 * Anything derived from it is labelled "as of" that timestamp, never presented
 * as live.
 */

export interface AccountView {
  id: string;
  cash: string;
  starting: string;
  slippageBps: number;
  feeBps: number;
}

export interface SnapshotView {
  ts: string;
  equity: string;
  cash: string;
}

export interface PositionView {
  symbol: string;
  /** Signed: negative is short. */
  qty: string;
  avgPrice: string;
  realizedPnl: string;
  /** False when this asset can never be routed to Gateway, so it is paper-only. */
  liveSupported: boolean;
  /** Beta perps and memecoins. Advisory label only. */
  beta: boolean;
}

export interface FillView {
  fillPrice: string;
  qty: string;
  fee: string;
  realizedPnl: string;
  filledAt: string;
}

export interface OrderView {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  type: string;
  qty: string;
  status: string;
  createdAt: string;
  rejection: { code?: string; message?: string } | null;
  fill: FillView | null;
}

export interface SessionReportView {
  startingBalance: string;
  endingEquity: string;
  totalReturnUsd: string;
  totalReturnPct: string;
  peakEquity: string;
  troughEquity: string;
  maxDrawdownPct: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: string;
  feesPaid: string;
}

export interface SessionView {
  id: string;
  status: "active" | "ended" | "expired";
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  report: SessionReportView | null;
}

export interface DashboardMetrics {
  starting: number;
  cash: number;
  equity: number;
  marketValue: number;
  costBasis: number;
  unrealized: number;
  realized: number;
  returnUsd: number;
  returnPct: number;
  peak: number;
  trough: number;
  drawdownPct: number;
  /** Timestamp of the snapshot the equity figures came from, when there is one. */
  latestTs: string | null;
}

export interface DashboardData {
  account: AccountView | null;
  snapshots: SnapshotView[];
  openPositions: PositionView[];
  orders: OrderView[];
  sessions: SessionView[];
  metrics: DashboardMetrics;
  error: string | null;
}

const EMPTY_METRICS: DashboardMetrics = {
  starting: 0,
  cash: 0,
  equity: 0,
  marketValue: 0,
  costBasis: 0,
  unrealized: 0,
  realized: 0,
  returnUsd: 0,
  returnPct: 0,
  peak: 0,
  trough: 0,
  drawdownPct: 0,
  latestTs: null,
};

export async function loadDashboard(): Promise<DashboardData> {
  const supabase = await createServerSupabase();

  const accountRes = await supabase
    .from("paper_accounts")
    .select("id,cash_balance::text,starting_balance::text,slippage_bps,fee_bps")
    .maybeSingle<{
      id: string;
      cash_balance: string;
      starting_balance: string;
      slippage_bps: number;
      fee_bps: number;
    }>();

  if (accountRes.error) {
    return { ...emptyData(), error: accountRes.error.message };
  }
  if (!accountRes.data) {
    // The signup trigger creates this row; its absence means 0007 never ran.
    return emptyData();
  }

  const [snapRes, posRes, orderRes, sessionRes] = await Promise.all([
    supabase
      .from("equity_snapshots")
      .select("ts,equity::text,cash::text")
      .order("ts", { ascending: false })
      .limit(500),
    supabase
      .from("positions")
      .select("asset_id,symbol,qty::text,avg_price::text,realized_pnl::text"),
    supabase
      .from("paper_orders")
      .select("id,symbol,side,type,qty::text,status,created_at,rejection")
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("sessions")
      .select("id,status,started_at,ends_at,ended_at,report")
      .order("started_at", { ascending: false })
      .limit(5),
  ]);

  const firstError = snapRes.error ?? posRes.error ?? orderRes.error ?? sessionRes.error;
  if (firstError) {
    return { ...emptyData(), error: firstError.message };
  }

  const account: AccountView = {
    id: accountRes.data.id,
    cash: accountRes.data.cash_balance,
    starting: accountRes.data.starting_balance,
    slippageBps: accountRes.data.slippage_bps,
    feeBps: accountRes.data.fee_bps,
  };

  // Newest first from the query, oldest first for the curve.
  const snapshots: SnapshotView[] = (snapRes.data ?? []).slice().reverse();

  const positionRows = posRes.data ?? [];
  const assetFlags = await loadAssetFlags(
    supabase,
    positionRows.map((row) => row.asset_id),
  );
  const positions: PositionView[] = positionRows.map((row) => {
    const flags = assetFlags.get(row.asset_id);
    return {
      symbol: row.symbol,
      qty: row.qty,
      avgPrice: row.avg_price,
      realizedPnl: row.realized_pnl,
      liveSupported: flags?.liveSupported ?? true,
      beta: flags?.beta ?? false,
    };
  });

  const orderRows = orderRes.data ?? [];
  const fillsByOrder = await loadFills(
    supabase,
    orderRows.map((order) => order.id),
  );
  const orders: OrderView[] = orderRows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    type: row.type,
    qty: row.qty,
    status: row.status,
    createdAt: row.created_at,
    rejection: narrowRejection(row.rejection),
    fill: fillsByOrder.get(row.id) ?? null,
  }));

  const sessions: SessionView[] = (sessionRes.data ?? []).map((row) => ({
    id: row.id,
    status: row.status,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    endedAt: row.ended_at,
    report: narrowReport(row.report),
  }));

  return {
    account,
    snapshots,
    openPositions: positions.filter((p) => Number(p.qty) !== 0),
    orders,
    sessions,
    metrics: computeMetrics(account, snapshots, positions),
    error: null,
  };
}

type SupabaseServer = Awaited<ReturnType<typeof createServerSupabase>>;

/**
 * Reads the live/beta flag for each held asset.
 *
 * A missing flag defaults to live-"supported" rather than paper-only: showing a
 * false "paper only" badge on a live asset would be worse than showing none.
 */
async function loadAssetFlags(
  supabase: SupabaseServer,
  assetIds: string[],
): Promise<Map<string, { liveSupported: boolean; beta: boolean }>> {
  const map = new Map<string, { liveSupported: boolean; beta: boolean }>();
  const unique = [...new Set(assetIds)];
  if (unique.length === 0) return map;

  const { data } = await supabase.from("assets").select("id,live_supported,beta").in("id", unique);
  for (const row of data ?? []) {
    map.set(row.id, { liveSupported: row.live_supported, beta: row.beta });
  }
  return map;
}

async function loadFills(
  supabase: SupabaseServer,
  orderIds: string[],
): Promise<Map<string, FillView>> {
  const map = new Map<string, FillView>();
  if (orderIds.length === 0) return map;

  const { data } = await supabase
    .from("paper_fills")
    .select("order_id,fill_price::text,qty::text,fee::text,realized_pnl::text,filled_at")
    .in("order_id", orderIds);

  for (const row of data ?? []) {
    map.set(row.order_id, {
      fillPrice: row.fill_price,
      qty: row.qty,
      fee: row.fee,
      realizedPnl: row.realized_pnl,
      filledAt: row.filled_at,
    });
  }
  return map;
}

/**
 * Account-level arithmetic, in display units only.
 *
 * Every stored value stays a string until it is formatted. `marketValue` is
 * equity minus the cash recorded in the same snapshot, so the two always add up;
 * `unrealized` subtracts the stored cost basis of the open positions from it.
 */
function computeMetrics(
  account: AccountView,
  snapshots: SnapshotView[],
  positions: PositionView[],
): DashboardMetrics {
  const starting = num(account.starting);
  const cashNow = num(account.cash);
  const latest = snapshots.length > 0 ? snapshots[snapshots.length - 1]! : null;

  const cashAtSnapshot = latest ? num(latest.cash) : cashNow;
  const equity = latest ? num(latest.equity) : cashNow;
  const marketValue = equity - cashAtSnapshot;

  let costBasis = 0;
  let realized = 0;
  for (const position of positions) {
    realized += num(position.realizedPnl);
    const qty = num(position.qty);
    if (qty !== 0) costBasis += qty * num(position.avgPrice);
  }

  const series = [starting, ...snapshots.map((point) => num(point.equity))];
  let peak = series[0] ?? starting;
  let trough = series[0] ?? starting;
  let drawdown = 0;
  let runningPeak = peak;
  for (const value of series) {
    if (value > peak) peak = value;
    if (value < trough) trough = value;
    if (value > runningPeak) runningPeak = value;
    if (runningPeak > 0) {
      const fall = (runningPeak - value) / runningPeak;
      if (fall > drawdown) drawdown = fall;
    }
  }

  return {
    starting,
    cash: cashNow,
    equity,
    marketValue,
    costBasis,
    unrealized: marketValue - costBasis,
    realized,
    returnUsd: equity - starting,
    returnPct: starting > 0 ? ((equity - starting) / starting) * 100 : 0,
    peak,
    trough,
    drawdownPct: drawdown * 100,
    latestTs: latest?.ts ?? null,
  };
}

function narrowRejection(value: unknown): { code?: string; message?: string } | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as { code?: unknown; message?: unknown };
  return {
    code: typeof record.code === "string" ? record.code : undefined,
    message: typeof record.message === "string" ? record.message : undefined,
  };
}

function narrowReport(value: unknown): SessionReportView | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("startingBalance" in value) || !("endingEquity" in value)) return null;
  return value as SessionReportView;
}

function num(value: string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function emptyData(): DashboardData {
  return {
    account: null,
    snapshots: [],
    openPositions: [],
    orders: [],
    sessions: [],
    metrics: EMPTY_METRICS,
    error: null,
  };
}
