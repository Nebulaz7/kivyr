/**
 * A full paper session, end to end, on a real True Markets price.
 *
 * This is the Day 2 exit criterion: run a whole session through a script with
 * correct P&L, long before any dashboard exists. If the numbers here are wrong,
 * nothing built on top of them can be right.
 *
 * The entry price is real (Market Data API, 30s close). The later marks are
 * deterministic offsets from it, because a test that waits for the market to
 * move tests nothing. Each step prints mid, fill, cash and position, so the
 * arithmetic can be checked by eye.
 *
 * Usage:
 *   node scripts/paper-session.ts
 *   node scripts/paper-session.ts --symbol BTC
 */
import { fetchCatalog, resolveSymbol } from "../src/gateway/assets.ts";
import { getPriceForAsset } from "../src/prices/service.ts";
import {
  applyFillToAccount,
  buildReport,
  computeFill,
  dec,
  equity,
  qty as roundQty,
  usd,
  type EquityPoint,
  type PositionState,
} from "@kivyr/engine";

const START_CASH = "100000";
const SLIPPAGE_BPS = 10;
const FEE_BPS = 20;

interface Step {
  label: string;
  side: "buy" | "sell";
  /** Spend or raise this many dollars, at the fill price. */
  notionalUsd?: string;
  /** Flatten whatever is open, at this mark. */
  closeAll?: boolean;
  /** Mark for this step, as a multiple of the real entry price. */
  markFactor: string;
}

const STEPS: Step[] = [
  { label: "open long", side: "buy", notionalUsd: "5000", markFactor: "1" },
  { label: "add to the long", side: "buy", notionalUsd: "3000", markFactor: "1.008" },
  { label: "trim on a dip", side: "sell", notionalUsd: "4000", markFactor: "0.988" },
  { label: "sell through: flip to short", side: "sell", notionalUsd: "8000", markFactor: "0.995" },
  { label: "cover the rest", side: "buy", closeAll: true, markFactor: "0.980" },
];

const args = parseArgs(process.argv.slice(2));
const SYMBOL = args.symbol ?? "SOL";

async function main(): Promise<void> {
  const catalog = await fetchCatalog();
  const asset = resolveSymbol(catalog, SYMBOL);
  if (!asset) throw new Error(`${SYMBOL} is not in the asset catalog`);

  const quote = await getPriceForAsset(asset);
  const entry = quote.price;

  console.log(`\n${asset.symbol}  ${asset.venue}/${asset.type}  live=${asset.liveSupported}`);
  console.log(`real entry price ${entry}  [${quote.interval}]`);
  console.log(`cash ${START_CASH}  slippage ${SLIPPAGE_BPS}bps  fee ${FEE_BPS}bps\n`);

  let cash = START_CASH;
  let position: PositionState | null = null;
  let feesPaid = "0";
  const outcomes: string[] = [];
  const points: EquityPoint[] = [];

  header();

  for (const [index, step] of STEPS.entries()) {
    const mark = dec(entry).mul(dec(step.markFactor)).toDecimalPlaces(12);
    const size = stepSize(step, mark, position);

    if (size.lte(0)) {
      throw new Error(`step "${step.label}" has nothing to trade`);
    }

    const fill = computeFill({
      midPrice: mark.toFixed(),
      side: step.side,
      qty: roundQty(size),
      slippageBps: SLIPPAGE_BPS,
      feeBps: FEE_BPS,
    });

    const change = applyFillToAccount({
      cash,
      position,
      fill: { side: step.side, qty: fill.qty, price: fill.fillPrice, fee: fill.fee },
    });

    cash = change.cash;
    position = change.position;
    feesPaid = dec(feesPaid).plus(dec(fill.fee)).toFixed();

    const realized = change.positionChange.realizedPnlDelta;
    if (!dec(realized).isZero()) outcomes.push(realized);

    const marked = [{ position, markPrice: mark.toFixed() }];
    const markEquity = equity(cash, marked);
    points.push({ ts: String(index + 1), equity: markEquity });

    row({
      step: step.label,
      side: step.side,
      mark: mark.toFixed(6),
      fillPrice: fill.fillPrice,
      qty: fill.qty,
      fee: fill.fee,
      realized,
      cash,
      posQty: position.qty,
      avg: position.avgPrice,
      equity: markEquity,
    });
  }

  const report = buildReport({
    startingBalance: START_CASH,
    points,
    outcomes,
    feesPaid,
  });

  summary(report);
  reconcile({ cash, position, feesPaid, starting: START_CASH, outcomes });
}

function stepSize(step: Step, mark: ReturnType<typeof dec>, position: PositionState | null) {
  if (step.closeAll) return dec(position?.qty ?? "0").abs();

  const frac = dec(SLIPPAGE_BPS).div(10_000);
  const slipped =
    step.side === "buy"
      ? mark.mul(dec(1).plus(frac))
      : mark.mul(dec(1).minus(frac));

  return dec(step.notionalUsd ?? "0").div(slipped);
}

/**
 * The ledger has to close: with nothing open, cash must equal the starting
 * balance plus every realized result minus the fees paid. If this drifts, the
 * engine is leaking somewhere and no UI work will hide it.
 */
function reconcile(input: {
  cash: string;
  position: PositionState | null;
  feesPaid: string;
  starting: string;
  outcomes: readonly string[];
}): void {
  const realized = input.outcomes.reduce((total, o) => total.plus(dec(o)), dec(0));
  const expected = dec(input.starting).plus(realized).minus(dec(input.feesPaid));
  const flat = dec(input.position?.qty ?? "0").isZero();
  const ok = flat && expected.eq(dec(input.cash));

  console.log(
    `\n${ok ? "✓" : "✗"} ledger reconciles: cash ${input.cash} == ` +
      `${input.starting} + ${usd(realized)} realized - ${input.feesPaid} fees`,
  );
  if (!ok) {
    console.log(`  position is ${flat ? "flat" : `not flat (${input.position?.qty})`}`);
    console.log(`  expected ${usd(expected)}, got ${input.cash}`);
    process.exitCode = 1;
  }
}

function header(): void {
  console.log(
    [
      "step".padEnd(30),
      "side".padEnd(5),
      "mark".padStart(12),
      "fill".padStart(12),
      "qty".padStart(14),
      "fee".padStart(9),
      "realized".padStart(10),
      "cash".padStart(13),
      "position".padStart(14),
      "avg".padStart(12),
    ].join(" "),
  );
  console.log("-".repeat(145));
}

function row(r: {
  step: string;
  side: string;
  mark: string;
  fillPrice: string;
  qty: string;
  fee: string;
  realized: string;
  cash: string;
  posQty: string;
  avg: string;
  equity: string;
}): void {
  console.log(
    [
      r.step.padEnd(30),
      r.side.padEnd(5),
      r.mark.padStart(12),
      r.fillPrice.padStart(12),
      fmt(r.qty, 6).padStart(14),
      fmt(r.fee, 4).padStart(9),
      fmt(r.realized, 2).padStart(10),
      fmt(r.cash, 2).padStart(13),
      fmt(r.posQty, 6).padStart(14),
      fmt(r.avg, 2).padStart(12),
    ].join(" "),
  );
  console.log(`  equity ${r.equity}`);
}

/** Display rounding, on Decimal rather than Number: this file is no exception. */
function fmt(value: string, dp: number): string {
  return dec(value).toDecimalPlaces(dp).toFixed();
}

function summary(report: ReturnType<typeof buildReport>): void {
  console.log("\nsession report");
  console.log(`  starting        ${report.startingBalance}`);
  console.log(`  ending equity   ${report.endingEquity}`);
  console.log(`  return          ${report.totalReturnUsd} (${report.totalReturnPct}%)`);
  console.log(`  peak / trough   ${report.peakEquity} / ${report.troughEquity}`);
  console.log(`  max drawdown    ${report.maxDrawdownPct}%`);
  console.log(`  trades          ${report.trades}  (${report.wins}W / ${report.losses}L)`);
  console.log(`  win rate        ${report.winRatePct}%`);
  console.log(`  fees paid       ${report.feesPaid}`);
}

function parseArgs(argv: string[]): { symbol?: string } {
  const out: { symbol?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--symbol") out.symbol = argv[i + 1];
  }
  return out;
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
