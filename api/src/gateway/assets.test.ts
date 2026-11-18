import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, resolveSymbol, supportsLimit, type Asset } from "./assets.ts";

function raw(overrides: Record<string, unknown> = {}) {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    symbol: "TEST",
    name: "Test",
    chain: "solana",
    venue: "defi",
    type: "spot",
    asset_class: "crypto",
    status: "active",
    tradeable: true,
    is_active: true,
    order_types: ["market"],
    economic_asset_id: "00000000-0000-0000-0000-0000000000aa",
    ...overrides,
  } as never;
}

test("live_supported requires defi, tradeable and active", () => {
  assert.equal(normalize(raw()).liveSupported, true);
  assert.equal(normalize(raw({ venue: "cefi" })).liveSupported, false);
  assert.equal(normalize(raw({ tradeable: false })).liveSupported, false);
  assert.equal(normalize(raw({ status: "sell_only" })).liveSupported, false);
});

test("beta marks perps and memecoins, and nothing else", () => {
  assert.deepEqual(
    [normalize(raw({ type: "perp" })).beta, normalize(raw({ type: "perp" })).betaReason],
    [true, "perp"],
  );

  // Tokenized stocks are not Beta. They are live and fully supported.
  assert.equal(normalize(raw({ asset_class: "stock", chain: "base" })).beta, false);

  // pump.fun launch: a Solana mint address ending in "pump".
  const pumpCoin = normalize(
    raw({ symbol: "A47", address: "CN162nCPpq3DxPCyKLbAvEJeB1aCxsnVTEG4ZU8vpump" }),
  );
  assert.equal(pumpCoin.beta, true);
  assert.equal(pumpCoin.betaReason, "memecoin");

  const knownCoin = normalize(raw({ symbol: "BONK" }));
  assert.equal(knownCoin.betaReason, "memecoin");

  assert.equal(normalize(raw({ symbol: "SOL" })).beta, false);
});

test("a 'pump' suffix on another chain is not a memecoin signal", () => {
  const asset = normalize(raw({ chain: "base", address: "0xabc...pump" }));
  assert.equal(asset.beta, false);
});

test("limit support comes from the catalog's order_types", () => {
  assert.equal(supportsLimit(normalize(raw())), false);
  assert.equal(supportsLimit(normalize(raw({ order_types: ["market", "limit"] }))), true);
});

test("resolveSymbol prefers a live defi listing over cefi and over perp", () => {
  const spot: Asset = normalize(raw({ id: "spot-defi", chain: "solana" }));
  const cefi: Asset = normalize(raw({ id: "cefi", venue: "cefi", chain: null }));
  const perp: Asset = normalize(raw({ id: "perp", type: "perp", chain: "hypercore-perp" }));

  // Order in the array must not decide the outcome.
  assert.equal(resolveSymbol([perp, cefi, spot], "TEST")?.id, "spot-defi");
  assert.equal(resolveSymbol([cefi, perp, spot], "TEST")?.id, "spot-defi");
});

test("resolveSymbol falls back to the only perp listing when there is no spot", () => {
  const perp = normalize(raw({ id: "only-perp", type: "perp", chain: "hypercore-perp" }));
  assert.equal(resolveSymbol([perp], "TEST")?.id, "only-perp");
});

test("resolveSymbol is case-insensitive and returns null for unknown symbols", () => {
  const spot = normalize(raw());
  assert.equal(resolveSymbol([spot], "test")?.id, spot.id);
  assert.equal(resolveSymbol([spot], "NOPE"), null);
});

test("a sell-only listing never wins over a tradeable one", () => {
  const sellOnly = normalize(raw({ id: "sell-only", status: "sell_only" }));
  const live = normalize(raw({ id: "live" }));
  assert.equal(resolveSymbol([sellOnly, live], "TEST")?.id, "live");
});
