import { bpsToFraction, dec, price, qty as roundQty, usd } from "./decimal.ts";
import { EngineError } from "./errors.ts";
import type { OrderSide } from "./types.ts";

export interface FillInput {
  midPrice: string;
  side: OrderSide;
  qty: string;
  /** The user's realism budget. Snapshotted onto the order, so it never moves. */
  slippageBps: number;
  feeBps: number;
}

export interface Fill {
  midPrice: string;
  fillPrice: string;
  qty: string;
  notional: string;
  fee: string;
  /** Cash movement: negative on a buy, positive on a sell. */
  cashDelta: string;
}

/**
 * Prices a hypothetical fill.
 *
 * Slippage always moves against the trader, never in their favour: a buy pays
 * above mid, a sell receives below. Modest and one-directional is the honest
 * model; a symmetric model would quietly hand out free money half the time.
 */
export function computeFill(input: FillInput): Fill {
  const mid = dec(input.midPrice);
  const size = dec(input.qty);

  if (!mid.isFinite() || mid.lte(0)) {
    throw new EngineError("INVALID_PRICE", "Mid price must be positive.", {
      midPrice: input.midPrice,
    });
  }
  if (!size.isFinite() || size.lte(0)) {
    throw new EngineError("INVALID_QTY", "Order quantity must be positive.", {
      qty: input.qty,
    });
  }
  if (!isValidBps(input.slippageBps) || !isValidBps(input.feeBps)) {
    throw new EngineError("INVALID_BPS", "Slippage and fee must be between 0 and 10000 bps.", {
      slippageBps: String(input.slippageBps),
      feeBps: String(input.feeBps),
    });
  }

  const drift = mid.mul(bpsToFraction(input.slippageBps));
  const fillPrice = input.side === "buy" ? mid.plus(drift) : mid.minus(drift);

  const notional = size.mul(fillPrice);
  const fee = notional.mul(bpsToFraction(input.feeBps));
  const cashDelta = input.side === "buy" ? notional.plus(fee).neg() : notional.minus(fee);

  return {
    midPrice: price(mid),
    fillPrice: price(fillPrice),
    qty: roundQty(size),
    notional: usd(notional),
    fee: usd(fee),
    cashDelta: usd(cashDelta),
  };
}

function isValidBps(bps: number): boolean {
  return Number.isFinite(bps) && bps >= 0 && bps <= 10_000;
}
