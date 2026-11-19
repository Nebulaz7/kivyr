import { Decimal, dec, usd } from "./decimal.ts";

export interface EquityPoint {
  ts: string;
  equity: string;
}

export interface Drawdown {
  /** Worst peak-to-trough fall, as a percentage of the peak. */
  pct: string;
  peak: string;
  trough: string;
}

export interface SessionReport {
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

/**
 * Largest peak-to-trough decline of the equity curve.
 *
 * Drawdown is what the user actually feels; total return hides it. Computed on
 * the running peak rather than the opening balance, so a session that climbs
 * and then gives some back is measured against the high it reached.
 */
export function maxDrawdown(points: readonly EquityPoint[]): Drawdown {
  let peak: Decimal | null = null;
  let worst = new Decimal(0);
  let worstPeak = new Decimal(0);
  let worstTrough = new Decimal(0);

  for (const point of points) {
    const value = dec(point.equity);
    if (peak === null || value.gt(peak)) peak = value;
    if (!peak.gt(0)) continue;

    const fall = peak.minus(value).div(peak);
    if (fall.gt(worst)) {
      worst = fall;
      worstPeak = peak;
      worstTrough = value;
    }
  }

  return {
    pct: worst.mul(100).toDecimalPlaces(4).toFixed(),
    peak: usd(worstPeak),
    trough: usd(worstTrough),
  };
}

/**
 * The report written once, when a session closes.
 *
 * `outcomes` is the realized P&L of each closing action, so a round trip counts
 * once. Breakeven trades are excluded from the win-rate denominator rather than
 * counted as losses, which would punish a trader for being flat.
 */
export function buildReport(input: {
  startingBalance: string;
  points: readonly EquityPoint[];
  outcomes: readonly string[];
  feesPaid: string;
}): SessionReport {
  const starting = dec(input.startingBalance);
  const ending = input.points.length > 0
    ? dec(input.points[input.points.length - 1]!.equity)
    : starting;

  const wins = input.outcomes.filter((o) => dec(o).gt(0)).length;
  const losses = input.outcomes.filter((o) => dec(o).lt(0)).length;
  const decided = wins + losses;

  const equities = input.points.map((p) => dec(p.equity));
  const peak = equities.reduce((a, b) => (b.gt(a) ? b : a), starting);
  const trough = equities.reduce((a, b) => (b.lt(a) ? b : a), starting);

  return {
    startingBalance: usd(starting),
    endingEquity: usd(ending),
    totalReturnUsd: usd(ending.minus(starting)),
    totalReturnPct: starting.isZero()
      ? "0"
      : ending.minus(starting).div(starting).mul(100).toDecimalPlaces(4).toFixed(),
    peakEquity: usd(peak),
    troughEquity: usd(trough),
    maxDrawdownPct: maxDrawdown(input.points).pct,
    trades: input.outcomes.length,
    wins,
    losses,
    winRatePct: decided === 0
      ? "0"
      : new Decimal(wins).div(decided).mul(100).toDecimalPlaces(2).toFixed(),
    feesPaid: usd(dec(input.feesPaid)),
  };
}
