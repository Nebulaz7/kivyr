/**
 * Display formatting. Inputs are money strings; the numbers here exist only to
 * lay out text and a curve, never to compute a balance that gets stored.
 */

function num(value: string | number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function fmtUsd(value: string | number): string {
  return num(value).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Same as `fmtUsd` but always carries an explicit + or - for signed values. */
export function fmtSignedUsd(value: string | number): string {
  const n = num(value);
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return sign + fmtUsd(Math.abs(n));
}

/** Percentages arrive already in percent units ("1.25" means 1.25%). */
export function fmtPct(value: string | number, digits = 2): string {
  return `${num(value).toFixed(digits)}%`;
}

export function fmtPrice(value: string | number): string {
  const n = num(value);
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  });
}

export function fmtQty(value: string | number): string {
  return num(value).toLocaleString("en-US", { maximumFractionDigits: 8 });
}

/** A deterministic clock label: the ISO string is already UTC. */
export function fmtClock(iso: string | null): string {
  if (!iso) return "—";
  return `${iso.slice(11, 19)} UTC`;
}

export function fmtDay(iso: string): string {
  return iso.slice(0, 10);
}

/** Emerald for gains, red for losses, neutral for flat. */
export function toneClass(value: string | number): string {
  const n = num(value);
  if (n > 0) return "text-emerald-600";
  if (n < 0) return "text-red-600";
  return "text-neutral-500";
}
