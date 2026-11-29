"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Connection = "connecting" | "live" | "polling";

/**
 * Keeps the desk fresh from Supabase Realtime instead of a blind timer.
 *
 * A single fill writes several rows at once — an order, a fill, a position and
 * an equity snapshot — so the subscription fires in a burst. Events are
 * coalesced into one server re-render, which re-runs `loadDashboard()` under RLS.
 * That keeps the server component the single source of truth and this file
 * purely a trigger.
 *
 * A slow fallback poll stays on in case realtime is disabled on the project or
 * the socket is blocked by a proxy, and the button is always there to pull by
 * hand. The tables are in the `supabase_realtime` publication and carry RLS
 * select policies (migrations 0005 and 0008), so a subscriber only ever sees its
 * own account's rows.
 */
export function RealtimeRefresh({
  accountId,
  fallbackMs = 30_000,
}: {
  accountId?: string;
  fallbackMs?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [connection, setConnection] = useState<Connection>(accountId ? "connecting" : "polling");
  const pendingRefresh = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const refresh = () => startTransition(() => router.refresh());

    // With no account there is nothing to subscribe to; the fallback poll and
    // the button still work, so the header behaves the same on the empty/error
    // screens.
    if (!accountId) {
      const poll = setInterval(refresh, fallbackMs);
      return () => clearInterval(poll);
    }

    const supabase = createClient();

    // Collapse a burst of row events into one refresh.
    const scheduleRefresh = () => {
      if (pendingRefresh.current) return;
      pendingRefresh.current = setTimeout(() => {
        pendingRefresh.current = null;
        refresh();
      }, 250);
    };

    const channel = supabase
      .channel(`paper-desk:${accountId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "paper_orders", filter: `account_id=eq.${accountId}` },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "positions", filter: `account_id=eq.${accountId}` },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "equity_snapshots", filter: `account_id=eq.${accountId}` },
        scheduleRefresh,
      )
      // paper_fills has no account_id column; RLS on the joined order scopes it.
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "paper_fills" },
        scheduleRefresh,
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") setConnection("live");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnection("polling");
        }
      });

    const poll = setInterval(refresh, fallbackMs);

    return () => {
      if (pendingRefresh.current) clearTimeout(pendingRefresh.current);
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [accountId, fallbackMs, router, startTransition]);

  const label =
    connection === "live"
      ? "Live"
      : connection === "polling"
        ? `Fallback · ${Math.round(fallbackMs / 1000)}s`
        : "Connecting…";

  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1.5 text-xs text-neutral-500">
        <span className="relative flex h-2 w-2">
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${
              connection === "live" ? "animate-ping bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              connection === "live" ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
        </span>
        {label}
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
