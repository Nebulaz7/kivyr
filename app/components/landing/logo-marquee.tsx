import { fetchLandingAssets } from "@/lib/landing/assets";
import { Marquee } from "./marquee";

/**
 * A band of real True Markets symbols with their logos. Async, so callers must
 * place it inside a `<Suspense>` boundary under `cacheComponents`.
 */
export async function LogoMarquee() {
  const assets = await fetchLandingAssets();

  return (
    <Marquee>
      {assets.map((asset) => (
        <div key={asset.symbol} className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-line bg-white p-1">
            {asset.iconUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={asset.iconUrl}
                alt=""
                width={22}
                height={22}
                loading="lazy"
                decoding="async"
                className="size-[22px] object-contain"
              />
            ) : (
              <span className="font-mono text-[10px] text-muted">{asset.label.slice(0, 1)}</span>
            )}
          </span>
          <span className="font-mono text-xs tracking-wide text-ink">{asset.label}</span>
        </div>
      ))}
    </Marquee>
  );
}

export function LogoMarqueeFallback() {
  return <div className="h-10 w-full animate-pulse bg-surface" />;
}
