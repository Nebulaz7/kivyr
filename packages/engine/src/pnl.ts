import { dec, usd } from "./decimal.ts";
import type { PositionState } from "./types.ts";

/** Signed market value: negative for a short, which is what equity needs. */
export function marketValue(position: PositionState, markPrice: string): string {
  return usd(dec(position.qty).mul(dec(markPrice)));
}

/**
 * Unrealized P&L against a mark.
 *
 * Signed quantity does the work: a short has negative qty, so a fall in price
 * produces a positive result without a separate branch.
 */
export function unrealizedPnl(position: PositionState, markPrice: string): string {
  return usd(dec(markPrice).minus(dec(position.avgPrice)).mul(dec(position.qty)));
}

export interface MarkedPosition {
  position: PositionState;
  markPrice: string;
}

/**
 * Equity is cash plus the marked value of everything held.
 *
 * The engine deliberately does not add `realizedPnl` here: realized P&L has
 * already flowed through cash, and adding it again would double count.
 */
export function equity(cash: string, marked: readonly MarkedPosition[]): string {
  let total = dec(cash);
  for (const item of marked) {
    total = total.plus(dec(item.position.qty).mul(dec(item.markPrice)));
  }
  return usd(total);
}

/** P&L of a position plus the cash it has already produced. */
export function totalPnl(position: PositionState, markPrice: string): string {
  return usd(dec(unrealizedPnl(position, markPrice)).plus(dec(position.realizedPnl)));
}
