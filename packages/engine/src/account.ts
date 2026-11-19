import { dec, usd } from "./decimal.ts";
import { EngineError } from "./errors.ts";
import { applyFillToPosition, type PositionChange, type PositionFill } from "./positions.ts";
import type { PositionState } from "./types.ts";

export interface AccountFill extends PositionFill {
  fee: string;
}

export interface ApplyFillInput {
  cash: string;
  position: PositionState | null;
  fill: AccountFill;
  /** Paper accounts allow shorts by default; set false for long-only. */
  allowShort?: boolean;
}

export interface AccountChange {
  cash: string;
  position: PositionState;
  positionChange: PositionChange;
}

/**
 * Moves cash and position together, or not at all.
 *
 * The cash check happens before anything is written, so an underfunded buy
 * leaves both sides untouched instead of half-applied. This is the function the
 * API will call inside one transaction.
 */
export function applyFillToAccount(input: ApplyFillInput): AccountChange {
  const cash = dec(input.cash);
  const size = dec(input.fill.qty);
  const px = dec(input.fill.price);
  const fee = dec(input.fill.fee);
  const held = dec(input.position?.qty ?? "0");

  if (input.fill.side === "buy") {
    const cost = size.mul(px).plus(fee);
    if (cash.lt(cost)) {
      throw new EngineError("INSUFFICIENT_CASH", "Not enough cash to fill this order.", {
        cash: usd(cash),
        required: usd(cost),
      });
    }
  } else if (input.allowShort === false && size.gt(held)) {
    throw new EngineError("INSUFFICIENT_POSITION", "Not enough position to sell.", {
      held: usd(held),
      requested: usd(size),
    });
  }

  const notional = size.mul(px);
  const cashDelta =
    input.fill.side === "buy" ? notional.plus(fee).neg() : notional.minus(fee);

  const positionChange = applyFillToPosition(
    input.position ?? { qty: "0", avgPrice: "0", realizedPnl: "0" },
    { side: input.fill.side, qty: input.fill.qty, price: input.fill.price },
  );

  return {
    cash: usd(cash.plus(cashDelta)),
    position: positionChange.position,
    positionChange,
  };
}
