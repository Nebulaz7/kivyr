/**
 * Landing-page asset catalog.
 *
 * The marketing page shows real logos from the same `assets` table the product
 * trades against — but it must never fail to render. So the curated list below
 * carries a known-good icon URL for every symbol, and the database is layered
 * on top only to stay current. A fetch failure degrades to the fallback, never
 * to an empty band.
 *
 * The table is anon-readable (RLS policy "assets are readable"), so this uses
 * the public anon key, not the service key.
 */
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";

export type LandingAsset = {
  /** Gateway symbol. */
  symbol: string;
  /** Ticker shown to the user (AAPLC is the spot Apple listing). */
  label: string;
  kind: "stock" | "crypto";
  iconUrl: string | null;
};

type Curated = LandingAsset & { fallbackIcon: string };

const stockIcon = (symbol: string) =>
  `https://api.elbstream.com/logos/symbol/${symbol}?format=png&size=128`;

/** Interleaved so the marquee reads as one market, not two lists. */
const CURATED: Curated[] = [
  { symbol: "NVDA", label: "NVDA", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("NVDA") },
  {
    symbol: "BTC",
    label: "BTC",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/1/small/bitcoin.png?1696501400",
  },
  { symbol: "TSLA", label: "TSLA", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("TSLA") },
  {
    symbol: "ETH",
    label: "ETH",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/279/small/ethereum.png?1696501628",
  },
  { symbol: "MSFT", label: "MSFT", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("MSFT") },
  {
    symbol: "SOL",
    label: "SOL",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png?1718769756",
  },
  { symbol: "AMD", label: "AMD", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("AMD") },
  {
    symbol: "XRP",
    label: "XRP",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/44/small/xrp-symbol-white-128.png?1696501442",
  },
  { symbol: "AMZN", label: "AMZN", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("AMZN") },
  {
    symbol: "DOGE",
    label: "DOGE",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/5/small/dogecoin.png?1696501409",
  },
  { symbol: "GOOGL", label: "GOOGL", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("GOOGL") },
  {
    symbol: "NEAR",
    label: "NEAR",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/10365/small/near.jpg?1696510367",
  },
  { symbol: "META", label: "META", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("META") },
  {
    symbol: "INJ",
    label: "INJ",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/12882/small/Other_200x200.png?1738782212",
  },
  {
    symbol: "AAPLC",
    label: "AAPL",
    kind: "stock",
    iconUrl: null,
    fallbackIcon:
      "https://coin-images.coingecko.com/coins/images/102175597/small/aapl_200x200.png?1787068801",
  },
  {
    symbol: "AAVE",
    label: "AAVE",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon:
      "https://coin-images.coingecko.com/coins/images/12645/small/aave-token-round.png?1720472354",
  },
  { symbol: "PLTR", label: "PLTR", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("PLTR") },
  {
    symbol: "ONDO",
    label: "ONDO",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/31700/small/usdy_%281%29.png?1696530524",
  },
  { symbol: "NFLX", label: "NFLX", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("NFLX") },
  {
    symbol: "ENA",
    label: "ENA",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/33613/small/usde.png?1733810059",
  },
  { symbol: "SHOP", label: "SHOP", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("SHOP") },
  {
    symbol: "JUP",
    label: "JUP",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/34188/small/jup.png?1704266489",
  },
  { symbol: "MSTR", label: "MSTR", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("MSTR") },
  {
    symbol: "RENDER",
    label: "RENDER",
    kind: "crypto",
    iconUrl: null,
    fallbackIcon: "https://coin-images.coingecko.com/coins/images/11636/small/rndr.png?1696511529",
  },
  { symbol: "CRCL", label: "CRCL", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("CRCL") },
  { symbol: "COIN", label: "COIN", kind: "stock", iconUrl: null, fallbackIcon: stockIcon("COIN") },
];

type AssetRow = { symbol: string; type: string; icon_url: string | null };

/**
 * Live icon URLs keyed by symbol, preferring the spot listing over a perp when
 * a symbol appears twice. Never throws: a network or auth failure just means
 * the curated fallbacks are used.
 */
async function iconUrlsFromDatabase(): Promise<Map<string, string>> {
  const icons = new Map<string, string>();

  let base: string;
  let key: string;
  try {
    base = supabaseUrl();
    key = supabaseAnonKey();
  } catch {
    return icons;
  }

  const query = new URLSearchParams();
  query.set("select", "symbol,type,icon_url");
  query.set("live_supported", "eq.true");
  query.set("icon_url", "not.is.null");
  query.set("symbol", `in.(${CURATED.map((asset) => asset.symbol).join(",")})`);

  try {
    const res = await fetch(`${base}/rest/v1/assets?${query.toString()}`, {
      headers: { apikey: key },
    });
    if (!res.ok) return icons;

    const rows = (await res.json()) as AssetRow[];
    const seenSpot = new Set<string>();
    for (const row of rows) {
      if (!row.icon_url) continue;
      // A spot listing always wins; otherwise first perp seen is fine.
      if (row.type === "spot") {
        icons.set(row.symbol, row.icon_url);
        seenSpot.add(row.symbol);
      } else if (!icons.has(row.symbol) || !seenSpot.has(row.symbol)) {
        icons.set(row.symbol, row.icon_url);
      }
    }
  } catch {
    // Fall through to curated icons.
  }

  return icons;
}

export async function fetchLandingAssets(): Promise<LandingAsset[]> {
  const liveIcons = await iconUrlsFromDatabase();
  return CURATED.map(({ fallbackIcon, ...asset }) => ({
    ...asset,
    iconUrl: liveIcons.get(asset.symbol) ?? fallbackIcon,
  }));
}
