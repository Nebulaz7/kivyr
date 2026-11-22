"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeps the desk fresh without a realtime subscription.
 *
 * The worker writes an equity point every 30 seconds, so a full server re-render
 * every 15 seconds shows new fills and marks with no client-side state to keep
 * in sync. The manual button exists because the worker is optional in local dev:
 * without it running, the only way to see a change is to pull it yourself.
 */
export function AutoRefresh({ intervalMs = 15_000 }: { intervalMs?: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const id = setInterval(() => {
      startTransition(() => router.refresh());
    }, intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);

  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1.5 text-xs text-neutral-500">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        Live · {Math.round(intervalMs / 1000)}s
      </span>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={pending}
        className="rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
      >
        {pending ? "Refreshing…" : "Refresh"}
      </button>
    </div>
  );
}
