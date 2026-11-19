import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFillToPosition } from "./positions.ts";
import type { PositionState } from "./types.ts";

const FLAT: PositionState = { qty: "0", avgPrice: "0", realizedPnl: "0" };
const LONG_10_AT_100: PositionState = { qty: "10", avgPrice: "100", realizedPnl: "0" };
const SHORT_5_AT_110: PositionState = { qty: "-5", avgPrice: "110", realizedPnl: "0" };

test("buying from flat opens a long at the fill price", () => {
  const { position, realizedPnlDelta, flipped } = applyFillToPosition(FLAT, {
    side: "buy",
    qty: "10",
    price: "100",
  });

  assert.equal(position.qty, "10");
  assert.equal(position.avgPrice, "100");
  assert.equal(realizedPnlDelta, "0");
  assert.equal(flipped, false);
});

test("adding to a long re-averages the cost", () => {
  const { position } = applyFillToPosition(LONG_10_AT_100, {
    side: "buy",
    qty: "10",
    price: "120",
  });

  // (10 * 100 + 10 * 120) / 20
  assert.equal(position.qty, "20");
  assert.equal(position.avgPrice, "110");
});

test("adding to a short re-averages the cost", () => {
  const { position } = applyFillToPosition(SHORT_5_AT_110, {
    side: "sell",
    qty: "5",
    price: "90",
  });

  assert.equal(position.qty, "-10");
  assert.equal(position.avgPrice, "100");
});

test("a partial sell keeps the average price and books profit", () => {
  const { position, realizedPnlDelta, closedQty, flipped } = applyFillToPosition(
    { qty: "20", avgPrice: "110", realizedPnl: "0" },
    { side: "sell", qty: "5", price: "130" },
  );

  assert.equal(position.qty, "15");
  assert.equal(position.avgPrice, "110", "the remaining units keep their cost");
  assert.equal(realizedPnlDelta, "100"); // (130 - 110) * 5
  assert.equal(closedQty, "5");
  assert.equal(flipped, false);
});

test("selling through a long flips to a short at the fill price", () => {
  // The case naive code gets wrong: it blends the old long cost into the new
  // short, inventing a profit on units that were opened at 110.
  const { position, realizedPnlDelta, closedQty, flipped } = applyFillToPosition(
    LONG_10_AT_100,
    { side: "sell", qty: "15", price: "110" },
  );

  assert.equal(realizedPnlDelta, "100"); // only the 10 long units realise
  assert.equal(closedQty, "10");
  assert.equal(position.qty, "-5");
  assert.equal(
    position.avgPrice,
    "110",
    "the new short is carried at 110, never blended toward the long's 100",
  );
  assert.equal(flipped, true);
});

test("buying through a short flips to a long at the fill price", () => {
  const { position, realizedPnlDelta, closedQty, flipped } = applyFillToPosition(
    SHORT_5_AT_110,
    { side: "buy", qty: "8", price: "100" },
  );

  assert.equal(realizedPnlDelta, "50"); // short gained 10 on 5 units
  assert.equal(closedQty, "5");
  assert.equal(position.qty, "3");
  assert.equal(position.avgPrice, "100");
  assert.equal(flipped, true);
});

test("a fill that exactly closes leaves a flat position with no average", () => {
  const { position, realizedPnlDelta, flipped } = applyFillToPosition(SHORT_5_AT_110, {
    side: "buy",
    qty: "5",
    price: "100",
  });

  assert.equal(position.qty, "0");
  assert.equal(position.avgPrice, "0");
  assert.equal(realizedPnlDelta, "50");
  assert.equal(flipped, false, "closing flat is not a flip");
});

test("realized P&L accumulates across fills", () => {
  const first = applyFillToPosition({ qty: "10", avgPrice: "100", realizedPnl: "0" }, {
    side: "sell",
    qty: "5",
    price: "120",
  });
  const second = applyFillToPosition(first.position, { side: "sell", qty: "5", price: "80" });

  // +100 on the first close, -100 on the second.
  assert.equal(first.position.realizedPnl, "100");
  assert.equal(second.position.realizedPnl, "0");
  assert.equal(second.position.qty, "0");
});

test("a short profits when the price falls", () => {
  const { realizedPnlDelta } = applyFillToPosition(SHORT_5_AT_110, {
    side: "buy",
    qty: "5",
    price: "90",
  });

  assert.equal(realizedPnlDelta, "100"); // (110 - 90) * 5
});

test("rejects a non-positive quantity and a non-positive price", () => {
  assert.throws(
    () => applyFillToPosition(FLAT, { side: "buy", qty: "0", price: "100" }),
    /quantity must be positive/i,
  );
  assert.throws(
    () => applyFillToPosition(FLAT, { side: "buy", qty: "1", price: "0" }),
    /price must be positive/i,
  );
});
