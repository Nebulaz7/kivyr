import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFillToAccount } from "./account.ts";
import { equity } from "./pnl.ts";

test("a buy debits notional plus fee", () => {
  const { cash, position } = applyFillToAccount({
    cash: "1000",
    position: null,
    fill: { side: "buy", qty: "5", price: "100", fee: "0.5" },
  });

  assert.equal(cash, "499.5");
  assert.equal(position.qty, "5");
  assert.equal(position.avgPrice, "100");
});

test("a sell credits notional less fee", () => {
  const { cash } = applyFillToAccount({
    cash: "0",
    position: { qty: "5", avgPrice: "100", realizedPnl: "0" },
    fill: { side: "sell", qty: "5", price: "120", fee: "0.6" },
  });

  assert.equal(cash, "599.4");
});

test("an underfunded buy changes nothing", () => {
  assert.throws(
    () =>
      applyFillToAccount({
        cash: "50",
        position: null,
        fill: { side: "buy", qty: "5", price: "100", fee: "1" },
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match((error as { code?: string }).code ?? "", /INSUFFICIENT_CASH/);
      return true;
    },
  );
});

test("long-only mode refuses to open a short", () => {
  assert.throws(
    () =>
      applyFillToAccount({
        cash: "1000",
        position: null,
        fill: { side: "sell", qty: "1", price: "100", fee: "0" },
        allowShort: false,
      }),
    /not enough position/i,
  );
});

test("a full round trip reconciles: profit minus fees equals the cash change", () => {
  const start = "1000";

  const opened = applyFillToAccount({
    cash: start,
    position: null,
    fill: { side: "buy", qty: "5", price: "100", fee: "0.5" },
  });

  const closed = applyFillToAccount({
    cash: opened.cash,
    position: opened.position,
    fill: { side: "sell", qty: "5", price: "120", fee: "0.6" },
  });

  // Gross profit 100, fees 1.1, so cash must be 1000 + 98.9 and nothing is held.
  assert.equal(closed.cash, "1098.9");
  assert.equal(closed.position.qty, "0");
  assert.equal(closed.position.realizedPnl, "100");
  assert.equal(equity(closed.cash, []), "1098.9");
});

test("equity marks open positions at the current price", () => {
  const { cash, position } = applyFillToAccount({
    cash: "1000",
    position: null,
    fill: { side: "buy", qty: "5", price: "100", fee: "0" },
  });

  // 500 cash left, 5 units now worth 120 each.
  assert.equal(cash, "500");
  assert.equal(equity(cash, [{ position, markPrice: "120" }]), "1100");
});

test("equity subtracts the cost of a short", () => {
  const { cash, position } = applyFillToAccount({
    cash: "1000",
    position: null,
    fill: { side: "sell", qty: "5", price: "100", fee: "0" },
  });

  // Shorting put 500 in cash but owes 5 units at mark: 1500 - 600 at a 120 mark.
  assert.equal(cash, "1500");
  assert.equal(equity(cash, [{ position, markPrice: "120" }]), "900");
});
