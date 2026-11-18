import { request } from "./client.ts";

export type Venue = "defi" | "cefi";
export type AssetType = "spot" | "perp";
export type AssetClass = "crypto" | "stock";
export type AssetStatus = "active" | "sell_only";

/** One entry from `GET /v1/gateway/assets`, trimmed to the fields we use. */
interface RawAsset {
  id: string;
  economic_asset_id?: string;
  chain?: string | null;
  address?: string | null;
  symbol: string;
  name?: string;
  decimals?: number;
  slug?: string;
  is_active?: boolean;
  status?: string;
  tradeable?: boolean;
  stable?: boolean;
  venue?: string;
  type?: string;
  asset_class?: string;
  icon?: string;
  order_types?: string[];
}

/**
 * A Kivyr asset. `id` is the Gateway `asset_id` orders are placed with; it is
 * NOT the id the Market Data API prices by (that is `marketDataAssetId`).
 */
export interface Asset {
  id: string;
  marketDataAssetId: string | null;
  symbol: string;
  name: string;
  chain: string | null;
  address: string | null;
  venue: Venue;
  type: AssetType;
  assetClass: AssetClass;
  status: AssetStatus;
  tradeable: boolean;
  isActive: boolean;
  stable: boolean;
  decimals: number | null;
  orderTypes: string[];
  /** True when a user can place a live order for this asset. */
  liveSupported: boolean;
  /**
   * Advisory label only: perps and memecoins. Beta assets can still be
   * live-tradeable; the tag says "support here is partial", not "disabled".
   */
  beta: boolean;
  /** Why `beta` is set, for the tag text. Null when not beta. */
  betaReason: "perp" | "memecoin" | null;
  slug: string | null;
  iconUrl: string | null;
}

/**
 * Fetches the whole catalog: the default listing is spot (crypto and
 * tokenized stock), and perps are opt-in.
 *
 * The catalog needs no token, so this works before an organization exists.
 */
export async function fetchCatalog(): Promise<Asset[]> {
  const [spot, perp] = await Promise.all([
    request<{ data: RawAsset[] }>("GET", "/v1/gateway/assets"),
    request<{ data: RawAsset[] }>("GET", "/v1/gateway/assets", {
      query: { product_type: "perp" },
    }),
  ]);

  const byId = new Map<string, Asset>();
  for (const raw of [...(spot.data ?? []), ...(perp.data ?? [])]) {
    const asset = normalize(raw);
    byId.set(asset.id, asset);
  }
  return [...byId.values()];
}

export function normalize(raw: RawAsset): Asset {
  const venue = raw.venue === "cefi" ? "cefi" : "defi";
  const type: AssetType = raw.type === "perp" ? "perp" : "spot";
  const assetClass: AssetClass = raw.asset_class === "stock" ? "stock" : "crypto";
  const status: AssetStatus = raw.status === "sell_only" ? "sell_only" : "active";
  const tradeable = raw.tradeable === true;
  const isActive = raw.is_active !== false;

  return {
    id: raw.id,
    marketDataAssetId: raw.economic_asset_id ?? null,
    symbol: raw.symbol,
    name: raw.name ?? raw.symbol,
    chain: raw.chain ?? null,
    address: raw.address ?? null,
    venue,
    type,
    assetClass,
    status,
    tradeable,
    isActive,
    stable: raw.stable === true,
    decimals: typeof raw.decimals === "number" ? raw.decimals : null,
    orderTypes: raw.order_types ?? ["market"],
    // Users can only trade assets whose venue is defi, and only when the asset
    // is tradeable and not sell-only. Everything else is paper-only in Kivyr.
    liveSupported: venue === "defi" && tradeable && isActive && status === "active",
    // Beta is advisory, not a gate. The catalog has no "memecoin" flag, so this
    // is a heuristic (see looksLikeMemecoin); it is deliberately narrow and
    // errs toward not labelling something Beta.
    ...betaFor(raw, type),
    slug: raw.slug ?? null,
    iconUrl: raw.icon ?? null,
  };
}

function betaFor(
  raw: RawAsset,
  type: AssetType,
): { beta: boolean; betaReason: "perp" | "memecoin" | null } {
  if (type === "perp") return { beta: true, betaReason: "perp" };
  if (looksLikeMemecoin(raw)) return { beta: true, betaReason: "memecoin" };
  return { beta: false, betaReason: null };
}

/**
 * Memecoin detection, such as it is.
 *
 * The catalog carries no "memecoin" flag, so this combines two cheap signals:
 *
 *   1. a pump.fun launch, which is a Solana mint address ending in "pump"
 *   2. a symbol on the well-known list below
 *
 * That catches most of what a user would call a memecoin and misses long-tail
 * ones, which is the safer direction: a mislabelled blue chip is worse than an
 * unlabelled joke token. Replacing this with a real column on the asset row is
 * the right fix once the data exists.
 */
function looksLikeMemecoin(raw: RawAsset): boolean {
  if (raw.chain === "solana" && raw.address?.toLowerCase().endsWith("pump")) {
    return true;
  }
  return KNOWN_MEMECOINS.has(raw.symbol.toUpperCase());
}

const KNOWN_MEMECOINS = new Set([
  "DOGE",
  "SHIB",
  "PEPE",
  "BONK",
  "WIF",
  "FLOKI",
  "TRUMP",
  "FARTCOIN",
  "POPCAT",
  "PNUT",
  "MOODENG",
  "GOAT",
  "MOG",
  "BRETT",
]);

export function supportsLimit(asset: Asset): boolean {
  return asset.orderTypes.includes("limit");
}

/**
 * Resolves a symbol to one asset.
 *
 * Symbols are not unique in the catalog: 18 of them exist on both a defi chain
 * and the CeFi venue, and perps can share a symbol with a stock. Kivyr's users
 * trade defi, so live-tradeable defi listings win.
 */
export function resolveSymbol(assets: Asset[], symbol: string): Asset | null {
  const wanted = symbol.trim().toUpperCase();
  const candidates = assets.filter((a) => a.symbol.toUpperCase() === wanted);
  if (candidates.length === 0) return null;

  const ranked = [...candidates].sort((a, b) => score(b) - score(a));
  return ranked[0] ?? null;
}

function score(asset: Asset): number {
  let value = 0;
  if (asset.liveSupported) value += 100;
  if (asset.venue === "defi") value += 20;
  if (asset.tradeable) value += 10;
  if (asset.status === "active") value += 5;
  // Prefer spot over perp when both are live, since it is the simpler instrument.
  if (asset.type === "spot") value += 1;
  return value;
}

/** Assets worth showing in a picker: live-tradeable first, then the rest. */
export function sortForDisplay(assets: Asset[]): Asset[] {
  return [...assets].sort((a, b) => {
    if (a.liveSupported !== b.liveSupported) return a.liveSupported ? -1 : 1;
    if (a.beta !== b.beta) return a.beta ? 1 : -1;
    return a.symbol.localeCompare(b.symbol);
  });
}
