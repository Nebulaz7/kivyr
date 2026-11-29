import { fetchLandingAssets } from "@/lib/landing/assets";
import { Marquee } from "./marquee";
import { eyebrow } from "./styles";

/**
 * A band of real True Markets symbols with their logos, scrolling slowly.
 * Async (it reads the assets table), so callers must place it inside a
 * `<Suspense>` boundary under `cacheComponents`.
 */
export async function LogoMarquee() {
  const assets = await fetchLandingAssets();

  return (
    <div>
      <p className={`${eyebrow} mb-6 text-center`}>Live catalog · real True Markets assets</p>
      <Marquee>
        {assets.map((asset) => (
          <div key={asset.symbol} className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-raised p-1.5">
              {asset.iconUrl ? (
                // Remote logos from the assets table; the Next image optimizer
                // is not worth the remotePatterns churn for a marquee.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={asset.iconUrl}
                  alt=""
                  width={24}
                  height={24}
                  loading="lazy"
                  decoding="async"
                  className="size-6 rounded-full object-contain"
                />
              ) : (
                <span className="font-mono text-[10px] text-muted">{asset.label.slice(0, 1)}</span>
              )}
            </span>
            <span className="font-mono text-xs tracking-wide text-muted">{asset.label}</span>
          </div>
        ))}
      </Marquee>
    </div>
  );
}

/** Shown while the asset fetch streams in. */
export function LogoMarqueeFallback() {
  return (
    <div>
      <div className="mx-auto mb-6 h-3 w-56 animate-pulse rounded-full bg-raised/60" />
      <div className="h-16 w-full animate-pulse rounded-full bg-raised/40" />
    </div>
  );
}
