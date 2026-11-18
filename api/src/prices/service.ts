import { request, GatewayError } from "../gateway/client.ts";
import type { Asset } from "../gateway/assets.ts";

/**
 * A point-in-time price. Prices stay strings all the way to the database: the
 * API returns them as strings to preserve decimal precision, and parsing them
 * into floats is how paper P&L starts drifting.
 */
export interface Price {
  symbol: string;
  /** Decimal string, exactly as the API returned it. */
  price: string;
  /** Which candle the number came from, e.g. "30s". */
  interval: string;
  assetClass: "spot" | "perp";
  fetchedAt: number;
}

interface Candle {
  interval: string;
  openPrice: string;
  closePrice: string;
  highPrice: string;
  lowPrice: string;
}

interface PricesResponse {
  asset_id?: string;
  symbol?: string;
  candles?: Candle[];
}

const DEFAULT_TTL_MS = 5_000;
const cache = new Map<string, Price>();

/**
 * Current price for a symbol from the Market Data API, which needs no token.
 *
 * This is the last traded price at 30-second granularity, not a bid/ask mid.
 * The BBO stream (`GET /v1/defi/market/stream/bbo`) does expose bid/ask but
 * only covers a subset of assets, so it is used as a refinement, never as the
 * only source.
 */
export async function getPrice(
  symbol: string,
  assetClass: "spot" | "perp" = "spot",
  { ttlMs = DEFAULT_TTL_MS }: { ttlMs?: number } = {},
): Promise<Price> {
  const key = `${assetClass}:${symbol.toUpperCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.fetchedAt < ttlMs) return hit;

  const response = await request<PricesResponse>("GET", "/v1/defi/market/prices", {
    query: { symbol: symbol.toUpperCase(), asset_class: assetClass },
  });

  const candle = pickFreshest(response.candles ?? []);
  if (!candle) {
    throw new GatewayError(404, "price_unavailable", `no price candles for ${symbol}`);
  }

  const price: Price = {
    symbol: response.symbol ?? symbol.toUpperCase(),
    price: candle.closePrice,
    interval: candle.interval,
    assetClass,
    fetchedAt: Date.now(),
  };
  cache.set(key, price);
  return price;
}

/** Convenience wrapper that uses the asset's own instrument type. */
export function getPriceForAsset(asset: Asset, options?: { ttlMs?: number }): Promise<Price> {
  return getPrice(asset.symbol, asset.type === "perp" ? "perp" : "spot", options);
}

/**
 * Prices several assets, reusing the cache. Failures are returned per symbol
 * instead of thrown, because one delisted asset must not blank a whole board.
 */
export async function getPrices(
  assets: Asset[],
  options?: { ttlMs?: number },
): Promise<Map<string, Price | Error>> {
  const results = new Map<string, Price | Error>();
  await Promise.all(
    assets.map(async (asset) => {
      try {
        results.set(asset.symbol, await getPriceForAsset(asset, options));
      } catch (error) {
        results.set(asset.symbol, error instanceof Error ? error : new Error(String(error)));
      }
    }),
  );
  return results;
}

export function clearPriceCache(): void {
  cache.clear();
}

/** Picks the shortest interval, which is the closest to "now". */
function pickFreshest(candles: Candle[]): Candle | null {
  const ranked = candles
    .filter((c) => c.closePrice)
    .sort((a, b) => intervalSeconds(a.interval) - intervalSeconds(b.interval));
  return ranked[0] ?? null;
}

function intervalSeconds(interval: string): number {
  const match = /^(\d+)([smhd])$/.exec(interval);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * (multipliers[unit!] ?? Number.MAX_SAFE_INTEGER);
}
