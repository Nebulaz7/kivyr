import { Decimal, dec, price, qty as roundQty, usd } from "./decimal.ts";
import { EngineError } from "./errors.ts";
import type { OrderSide, PositionState } from "./types.ts";

export interface PositionFill {
  side: OrderSide;
  qty: string;
  /** The actual fill price, after slippage. Never the mid. */
  price: string;
}

export interface PositionChange {
  position: PositionState;
  /** P&L booked by this fill. Zero when it only opens or adds. */
  realizedPnlDelta: string;
  /** How much of the order closed against the existing position. */
  closedQty: string;
  /** True when the fill reversed direction, long <-> short. */
  flipped: boolean;
}

/**
 * Applies one fill to a position.
 *
 * Quantity is signed, so there is one rule instead of three:
 *
 *   - same direction as the position (or from flat) -> weighted average moves
 *   - opposite direction -> the overlapping part is closed and realized,
 *     and any leftover opens a fresh position **at the fill price**
 *
 * That last clause is the flip, and it is where naive code breaks. The common
 * bug is averaging the old cost into the new side, which reports a profit that
 * never happened. Closing 10 long at 110 and opening 5 short at 110 leaves an
 * average of 110, not the blended 100 the old long was carried at.
 */
export function applyFillToPosition(current: PositionState, fill: PositionFill): PositionChange {
  const held = dec(current.qty);
  const avg = dec(current.avgPrice);
  const size = dec(fill.qty);
  const px = dec(fill.price);

  if (!size.isFinite() || size.lte(0)) {
    throw new EngineError("INVALID_QTY", "Fill quantity must be positive.", { qty: fill.qty });
  }
  if (!px.isFinite() || px.lte(0)) {
    throw new EngineError("INVALID_PRICE", "Fill price must be positive.", { price: fill.price });
  }

  const realized = dec(current.realizedPnl);
  const delta = fill.side === "buy" ? size : size.neg();

  // Opening a position, or adding to one, in the same direction.
  const opening = held.isZero() || held.isPositive() === delta.isPositive();

  if (opening) {
    const next = held.plus(delta);
    const nextAvg = held.isZero()
      ? px
      : held.abs().mul(avg).plus(size.mul(px)).div(next.abs());

    return {
      position: {
        qty: roundQty(next),
        avgPrice: price(nextAvg),
        realizedPnl: usd(realized),
      },
      realizedPnlDelta: "0",
      closedQty: "0",
      flipped: false,
    };
  }

  // Reducing, closing, or reversing.
  const closing = Decimal.min(size, held.abs());
  // A long profits when price rises, a short when it falls, hence the sign of
  // the held quantity rather than of the fill.
  const realizedDelta = px.minus(avg).mul(closing).mul(held.isPositive() ? 1 : -1);

  const remainder = size.minus(closing);
  const next = held.plus(delta);
  const flipped = !remainder.isZero() && next.isPositive() !== held.isPositive();

  return {
    position: {
      qty: roundQty(next),
      // Fully flat forgets the old cost. A flip carries the fill price, never a
      // blend of the two sides.
      avgPrice: next.isZero() ? "0" : remainder.isZero() ? price(avg) : price(px),
      realizedPnl: usd(realized.plus(realizedDelta)),
    },
    realizedPnlDelta: usd(realizedDelta),
    closedQty: roundQty(closing),
    flipped,
  };
}
