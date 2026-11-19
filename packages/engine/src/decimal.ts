import { Decimal } from "decimal.js";

/**
 * Exact money math.
 *
 * Postgres stores USD as numeric(20,8), prices as numeric(30,12) and quantities
 * as numeric(38,18). Every value leaving this module is rounded to one of those
 * widths, so it lands in its column without a second, different rounding step.
 *
 * Precision is set well above 38 digits so that the one division in the engine
 * (average price) cannot lose significant digits before it is rounded.
 */
Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

/** Decimal places, matching the column widths in database/migrations. */
export const USD_DP = 8;
export const PRICE_DP = 12;
export const QTY_DP = 18;

export function dec(value: string | number | Decimal): Decimal {
  return new Decimal(value);
}

/** `toFixed()` always yields plain notation; `toString()` can emit `1e-8`. */
export function usd(value: Decimal): string {
  return value.toDecimalPlaces(USD_DP).toFixed();
}

export function price(value: Decimal): string {
  return value.toDecimalPlaces(PRICE_DP).toFixed();
}

export function qty(value: Decimal): string {
  return value.toDecimalPlaces(QTY_DP).toFixed();
}

/** Basis points as a fraction: 10 bps -> 0.001 */
export function bpsToFraction(bps: number): Decimal {
  return new Decimal(bps).div(10_000);
}
