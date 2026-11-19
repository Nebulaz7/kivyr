/** Shared vocabulary for the engine. Mirrors the check constraints in the SQL. */

export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";

/**
 * A position at rest.
 *
 * `qty` is **signed**: positive is long, negative is short. A single signed
 * number is what makes the long-to-short flip a subtraction rather than a
 * special case, and it is the case naive implementations get wrong.
 */
export interface PositionState {
  qty: string;
  avgPrice: string;
  realizedPnl: string;
}

export const FLAT: PositionState = { qty: "0", avgPrice: "0", realizedPnl: "0" };
