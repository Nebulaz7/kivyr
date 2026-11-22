/**
 * Read models: a portfolio marked to market, an equity history, and a session
 * report.
 *
 * Everything here is derived, never stored twice. Cash and positions come from
 * their tables; marks come from the price service; equity is computed with the
 * same engine functions the fill path used. That is what keeps the dashboard and
 * the ledger from disagreeing.
 */
import {
  Decimal,
  buildReport,
  dec,
  equity as computeEquity,
  marketValue,
  unrealizedPnl,
  usd,
  type PositionState,
  type SessionReport,
} from "@kivyr/engine";
import { getPrice } from "../prices/service.ts";
import { getSkillBySlug } from "../skills/store.ts";
import { PaperError, sweepPendingOrders } from "./execute.ts";
import {
  createSession,
  endSession,
  getAccount,
  getAccountByUser,
  getAssetById,
  getSession,
  insertEquitySnapshot,
  listEquitySnapshots,
  listPositions,
  listSessionFills,
  type PaperAccount,
} from "./store.ts";

export interface PortfolioPosition {
  assetId: string;
  symbol: string;
  type: "spot" | "perp";
  /** Signed: negative is short. */
  qty: string;
  avgPrice: string;
  realizedPnl: string;
  markPrice: string;
  marketValue: string;
  unrealizedPnl: string;
  totalPnl: string;
  /** True when no live price was available and the average cost stood in. */
  priceStale: boolean;
}

export interface Portfolio {
  accountId: string;
  userId: string;
  cash: string;
  startingBalance: string;
  marketValue: string;
  equity: string;
  unrealizedPnl: string;
  /** Cumulative across every closed and open position on the account. */
  realizedPnl: string;
  slippageBps: number;
  feeBps: number;
  positions: PortfolioPosition[];
  /** Set when a resting order changed state during this read. */
  swept?: { filled: number; rejected: number };
}

/**
 * The account with every open position marked to the latest price.
 *
 * `equity` is cash plus signed market value, so a short correctly reduces it.
 * A position whose price cannot be fetched is marked at its average cost and
 * flagged `priceStale` rather than dropped — a missing quote must not make a
 * position vanish from a total.
 */
export async function getPortfolio(
  userId: string,
  options: { sweep?: boolean } = {},
): Promise<Portfolio> {
  const initial = await requireAccount(userId);

  // Lazy evaluation: a resting limit order should fill when the user looks,
  // not only when the worker runs. Best effort — a price outage must not fail a
  // portfolio read.
  let swept: Portfolio["swept"];
  if (options.sweep !== false) {
    try {
      const result = await sweepPendingOrders(initial.id);
      if (result.filled > 0 || result.rejected > 0) {
        swept = { filled: result.filled, rejected: result.rejected };
      }
    } catch {
      // ignore; the read below is still valid against current state
    }
  }

  // Re-read: a sweep may have moved cash and positions.
  const account = (swept ? await getAccount(initial.id) : initial) ?? initial;
  const rows = await listPositions(account.id);

  const positions: PortfolioPosition[] = [];
  let markedValue = new Decimal(0);
  let unrealized = new Decimal(0);
  let realized = new Decimal(0);

  for (const row of rows) {
    // Realized P&L lives on every position row, including closed ones, so the
    // account total is a sum over all of them regardless of qty.
    realized = realized.plus(dec(row.realizedPnl));
    if (dec(row.qty).isZero()) continue;

    const asset = await getAssetById(row.assetId);
    const type = asset?.type ?? "spot";

    let mark = row.avgPrice;
    let stale = true;
    try {
      mark = (await getPrice(row.symbol, type === "perp" ? "perp" : "spot")).price;
      stale = false;
    } catch {
      // keep avgPrice as the mark
    }

    const state: PositionState = { qty: row.qty, avgPrice: row.avgPrice, realizedPnl: row.realizedPnl };
    const value = marketValue(state, mark);

    markedValue = markedValue.plus(dec(value));
    unrealized = unrealized.plus(dec(unrealizedPnl(state, mark)));

    positions.push({
      assetId: row.assetId,
      symbol: row.symbol,
      type,
      qty: row.qty,
      avgPrice: row.avgPrice,
      realizedPnl: row.realizedPnl,
      markPrice: mark,
      marketValue: value,
      unrealizedPnl: unrealizedPnl(state, mark),
      totalPnl: usd(dec(unrealizedPnl(state, mark)).plus(dec(row.realizedPnl))),
      priceStale: stale,
    });
  }

  const marked = positions.map((p) => ({
    position: { qty: p.qty, avgPrice: p.avgPrice, realizedPnl: p.realizedPnl },
    markPrice: p.markPrice,
  }));

  return {
    accountId: account.id,
    userId: account.userId,
    cash: account.cashBalance,
    startingBalance: account.startingBalance,
    marketValue: usd(markedValue),
    equity: computeEquity(account.cashBalance, marked),
    unrealizedPnl: usd(unrealized),
    realizedPnl: usd(realized),
    slippageBps: account.slippageBps,
    feeBps: account.feeBps,
    positions,
    ...(swept ? { swept } : {}),
  };
}

export interface EquityPoint {
  ts: string;
  equity: string;
  cash: string;
}

export async function getEquityHistory(
  userId: string,
  options: { sessionId?: string | null; limit?: number } = {},
): Promise<EquityPoint[]> {
  const account = await requireAccount(userId);
  return listEquitySnapshots(account.id, {
    sessionId: options.sessionId ?? null,
    limit: options.limit,
  });
}

export interface SessionReportResult {
  sessionId: string;
  status: "active" | "ended" | "expired";
  startedAt: string;
  endsAt: string;
  startingEquity: string;
  /** The stored report when the session has closed, otherwise a live one. */
  report: SessionReport;
  /** False while the session is still running. */
  final: boolean;
}

/**
 * A session's report.
 *
 * A closed session has one written at close time; that stored copy is returned
 * as-is so the number does not drift as later fills land on the same account. An
 * open session has its report built on demand from the snapshots taken so far,
 * which is what lets an agent read its own score mid-run.
 */
export async function getSessionReport(
  userId: string,
  sessionId: string,
): Promise<SessionReportResult> {
  const account = await requireAccount(userId);
  const session = await getSession(sessionId);
  if (!session || session.accountId !== account.id) {
    throw new PaperError("SESSION_NOT_FOUND", "That session does not belong to this account.", {
      sessionId,
    });
  }

  const startingEquity = session.startingEquity ?? account.startingBalance;

  if (session.report && isStoredReport(session.report)) {
    return {
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      startingEquity,
      report: session.report,
      final: session.status !== "active",
    };
  }

  return {
    sessionId: session.id,
    status: session.status,
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    startingEquity,
    report: await buildLiveReport(account, session.id, startingEquity),
    final: false,
  };
}

export interface StartSessionResult {
  sessionId: string;
  status: "active";
  startedAt: string;
  endsAt: string;
  startingEquity: string;
  skillSlug: string | null;
}

/**
 * Opens a timed trading session.
 *
 * The starting equity is the account's marked equity right now, not its opening
 * cash: from the second session onward those differ, and measuring a session's
 * return against the account's original balance would be wrong.
 */
export async function startPaperSession(input: {
  userId: string;
  durationMinutes: number;
  skillSlug?: string | null;
  agentTokenId?: string | null;
}): Promise<StartSessionResult> {
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes <= 0) {
    throw new PaperError("INVALID_DURATION", "Session duration must be a positive number of minutes.");
  }

  const account = await requireAccount(input.userId);
  const portfolio = await getPortfolio(input.userId, { sweep: false });

  let skillId: string | null = null;
  if (input.skillSlug) {
    const skill = await getSkillBySlug(input.skillSlug);
    if (!skill) {
      throw new PaperError("UNKNOWN_SKILL", `No skill with slug ${input.skillSlug}.`, {
        skillSlug: input.skillSlug,
      });
    }
    skillId = skill.id;
  }

  const session = await createSession({
    accountId: account.id,
    durationMinutes: input.durationMinutes,
    startingEquity: portfolio.equity,
    skillId,
    agentTokenId: input.agentTokenId ?? null,
  });

  return {
    sessionId: session.id,
    status: "active",
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    startingEquity: portfolio.equity,
    skillSlug: input.skillSlug ?? null,
  };
}

export async function endPaperSession(
  userId: string,
  sessionId: string,
): Promise<SessionReportResult> {
  const account = await requireAccount(userId);
  const session = await getSession(sessionId);
  if (!session || session.accountId !== account.id) {
    throw new PaperError("SESSION_NOT_FOUND", "That session does not belong to this account.", {
      sessionId,
    });
  }

  if (session.report && isStoredReport(session.report)) {
    return {
      sessionId: session.id,
      status: session.status,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      startingEquity: session.startingEquity ?? account.startingBalance,
      report: session.report,
      final: true,
    };
  }

  const startingEquity = session.startingEquity ?? account.startingBalance;
  const points = await listEquitySnapshots(account.id, { sessionId: session.id });

  // Append the current mark so a session ended between snapshots still closes on
  // today's equity rather than the last 30-second tick.
  const portfolio = await getPortfolio(userId, { sweep: false });
  const withNow: EquityPoint[] = [
    ...points,
    { ts: new Date().toISOString(), equity: portfolio.equity, cash: portfolio.cash },
  ];

  const report = await buildFromPoints(account, session.id, startingEquity, withNow);

  // Persist the closing point too. The report is built from an in-memory copy of
  // `withNow`, so without this the curve a dashboard reads back would stop at
  // the last tick before the session closed.
  await insertEquitySnapshot({
    accountId: account.id,
    sessionId: session.id,
    equity: portfolio.equity,
    cash: portfolio.cash,
  });

  await endSession(session.id, report);

  return {
    sessionId: session.id,
    status: "ended",
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    startingEquity,
    report,
    final: true,
  };
}

// ---------------------------------------------------------------------------

async function requireAccount(userId: string): Promise<PaperAccount> {
  const account = await getAccountByUser(userId);
  if (!account) {
    throw new PaperError(
      "ACCOUNT_NOT_FOUND",
      "This user has no paper account. The signup trigger creates one; if this " +
        "persists, migration 0007 has not been applied.",
    );
  }
  return account;
}

async function buildLiveReport(
  account: PaperAccount,
  sessionId: string,
  startingEquity: string,
): Promise<SessionReport> {
  const points = await listEquitySnapshots(account.id, { sessionId });
  return buildFromPoints(account, sessionId, startingEquity, points);
}

async function buildFromPoints(
  _account: PaperAccount,
  sessionId: string,
  startingEquity: string,
  points: EquityPoint[],
): Promise<SessionReport> {
  const fills = await listSessionFills(sessionId);
  const fees = fills.reduce((total, f) => total.plus(dec(f.fee)), new Decimal(0));

  return buildReport({
    startingBalance: startingEquity,
    points: points.map((p) => ({ ts: p.ts, equity: p.equity })),
    outcomes: fills.map((f) => f.realizedPnl),
    feesPaid: usd(fees),
  });
}

/** Narrow an unknown jsonb blob to a report we are willing to hand back. */
function isStoredReport(value: unknown): value is SessionReport {
  return (
    typeof value === "object" &&
    value !== null &&
    "startingBalance" in value &&
    "endingEquity" in value &&
    "trades" in value
  );
}
