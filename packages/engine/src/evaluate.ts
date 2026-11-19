import { dec } from "./decimal.ts";
import { EngineError } from "./errors.ts";
import type { OrderSide, OrderType } from "./types.ts";

export interface EvaluableOrder {
  side: OrderSide;
  type: OrderType;
  limitPrice?: string | null;
  stopPrice?: string | null;
}

/**
 * Whether a resting order should fill at this mark.
 *
 * A buy limit fills at or below its price (the market came to it), a sell limit
 * at or above. Stops are the mirror image: a sell stop triggers at or below, a
 * buy stop at or above. Market orders are always eligible.
 */
export function isTriggered(order: EvaluableOrder, markPrice: string): boolean {
  if (order.type === "market") return true;

  const mark = dec(markPrice);
  if (!mark.isFinite() || mark.lte(0)) {
    throw new EngineError("INVALID_PRICE", "Mark price must be positive.", { markPrice });
  }

  if (order.type === "limit") {
    if (order.limitPrice == null) {
      throw new EngineError("INVALID_ORDER", "A limit order needs a limit price.", {
        type: order.type,
      });
    }
    const limit = dec(order.limitPrice);
    return order.side === "buy" ? mark.lte(limit) : mark.gte(limit);
  }

  if (order.stopPrice == null) {
    throw new EngineError("INVALID_ORDER", "A stop order needs a stop price.", {
      type: order.type,
    });
  }
  const stop = dec(order.stopPrice);
  return order.side === "buy" ? mark.gte(stop) : mark.lte(stop);
}
