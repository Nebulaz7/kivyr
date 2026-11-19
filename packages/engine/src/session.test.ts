import { test } from "node:test";
import assert from "node:assert/strict";
import { isTriggered } from "./evaluate.ts";
import { buildReport, maxDrawdown } from "./report.ts";
import { unrealizedPnl } from "./pnl.ts";

test("market orders are always eligible", () => {
  assert.equal(isTriggered({ side: "buy", type: "market" }, "100"), true);
  assert.equal(isTriggered({ side: "sell", type: "market" }, "1"), true);
});

test("a buy limit fills at or below its price, a sell limit at or above", () => {
  const buy = { side: "buy", type: "limit", limitPrice: "100" } as const;
  const sell = { side: "sell", type: "limit", limitPrice: "100" } as const;

  assert.equal(isTriggered(buy, "100"), true, "touching the limit fills");
  assert.equal(isTriggered(buy, "99.99"), true);
  assert.equal(isTriggered(buy, "100.01"), false);

  assert.equal(isTriggered(sell, "100"), true);
  assert.equal(isTriggered(sell, "100.01"), true);
  assert.equal(isTriggered(sell, "99.99"), false);
});

test("stops are the mirror of limits", () => {
  const sellStop = { side: "sell", type: "stop", stopPrice: "90" } as const;
  const buyStop = { side: "buy", type: "stop", stopPrice: "110" } as const;

  assert.equal(isTriggered(sellStop, "90"), true);
  assert.equal(isTriggered(sellStop, "89"), true);
  assert.equal(isTriggered(sellStop, "90.01"), false);

  assert.equal(isTriggered(buyStop, "110"), true);
  assert.equal(isTriggered(buyStop, "111"), true);
  assert.equal(isTriggered(buyStop, "109.99"), false);
});

test("a limit without a price is a structured error, not a guess", () => {
  assert.throws(
    () => isTriggered({ side: "buy", type: "limit" }, "100"),
    (error: unknown) => (error as { code?: string }).code === "INVALID_ORDER",
  );
});

test("drawdown is measured from the running peak, not the opening balance", () => {
  const points = [
    { ts: "1", equity: "100000" },
    { ts: "2", equity: "120000" },
    { ts: "3", equity: "90000" },
    { ts: "4", equity: "110000" },
  ];

  const dd = maxDrawdown(points);
  assert.equal(dd.pct, "25", "(120000 - 90000) / 120000");
  assert.equal(dd.peak, "120000");
  assert.equal(dd.trough, "90000");
});

test("an equity curve that only rises has no drawdown", () => {
  assert.equal(
    maxDrawdown([
      { ts: "1", equity: "100" },
      { ts: "2", equity: "110" },
    ]).pct,
    "0",
  );
});

test("the report totals return, drawdown, fees and win rate", () => {
  const report = buildReport({
    startingBalance: "100000",
    points: [
      { ts: "1", equity: "100000" },
      { ts: "2", equity: "104000" },
      { ts: "3", equity: "101000" },
    ],
    // One win, one loss, one breakeven.
    outcomes: ["400", "-300", "0"],
    feesPaid: "12",
  });

  assert.equal(report.endingEquity, "101000");
  assert.equal(report.totalReturnUsd, "1000");
  assert.equal(report.totalReturnPct, "1");
  assert.equal(report.trades, 3);
  assert.equal(report.wins, 1);
  assert.equal(report.losses, 1);
  assert.equal(report.winRatePct, "50", "breakeven is excluded, not counted as a loss");
  assert.equal(report.maxDrawdownPct, "2.8846"); // 3000 / 104000
  assert.equal(report.feesPaid, "12");
});

test("unrealized P&L is signed for both sides", () => {
  const long = { qty: "10", avgPrice: "100", realizedPnl: "0" };
  const short = { qty: "-10", avgPrice: "100", realizedPnl: "0" };

  assert.equal(unrealizedPnl(long, "110"), "100");
  assert.equal(unrealizedPnl(long, "90"), "-100");
  assert.equal(unrealizedPnl(short, "90"), "100");
  assert.equal(unrealizedPnl(short, "110"), "-100");
});
