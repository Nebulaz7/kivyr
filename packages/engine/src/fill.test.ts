import { test } from "node:test";
import assert from "node:assert/strict";
import { computeFill } from "./fill.ts";

const base = { midPrice: "100", qty: "10", slippageBps: 0, feeBps: 0 };

test("with no slippage the fill is the mid, both directions", () => {
  assert.equal(computeFill({ ...base, side: "buy" }).fillPrice, "100");
  assert.equal(computeFill({ ...base, side: "sell" }).fillPrice, "100");
});

test("slippage moves against the trader in both directions", () => {
  // 10 bps of 100 is 0.1. A buy pays it, a sell gives it up.
  assert.equal(computeFill({ ...base, side: "buy", slippageBps: 10 }).fillPrice, "100.1");
  assert.equal(computeFill({ ...base, side: "sell", slippageBps: 10 }).fillPrice, "99.9");
});

test("the fee is charged on the notional, and cash moves the right way", () => {
  const buy = computeFill({ ...base, side: "buy", feeBps: 20 });
  assert.equal(buy.notional, "1000");
  assert.equal(buy.fee, "2"); // 20 bps of 1000
  assert.equal(buy.cashDelta, "-1002", "a buy costs notional plus fee");

  const sell = computeFill({ ...base, side: "sell", feeBps: 20 });
  assert.equal(sell.fee, "2");
  assert.equal(sell.cashDelta, "998", "a sell returns notional less fee");
});

test("slippage and fee compound on the slipped price, not the mid", () => {
  const fill = computeFill({ midPrice: "100", qty: "10", side: "buy", slippageBps: 10, feeBps: 20 });

  assert.equal(fill.fillPrice, "100.1");
  assert.equal(fill.notional, "1001"); // 10 * 100.1, not 10 * 100
  assert.equal(fill.fee, "2.002"); // 20 bps of 1001
});

test("rejects a bad quantity, price, or basis-point setting", () => {
  assert.throws(() => computeFill({ ...base, side: "buy", qty: "-1" }), /quantity must be positive/i);
  assert.throws(() => computeFill({ ...base, side: "buy", midPrice: "0" }), /price must be positive/i);
  assert.throws(() => computeFill({ ...base, side: "buy", feeBps: -1 }), /between 0 and 10000/i);
});
