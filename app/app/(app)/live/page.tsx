import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { fmtClock, fmtQty, fmtUsd } from "../dashboard/format";
import { updateGuardrails } from "./actions";
import { LiveOrderActions } from "./actions-client";
import { btnPrimary, Card, inputClass, PageHeader } from "@/components/dashboard/ui";

/**
 * The live desk: funding, guardrails, and real-money orders.
 *
 * Guardrails and order history are read straight from Supabase under RLS (the
 * browser may read both). Only the wallet/funding view and the execution switch
 * come from the API, because only the API holds the Gateway keys. Approvals also
 * go through the API — the browser has no write access to `live_orders`.
 *
 * Everything that reads the session sits behind <Suspense>, per Cache Components.
 */
export default function LivePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="flex-1">
      <PageHeader title="Live" />
      <Suspense fallback={<Skeleton />}>
        <LiveBody searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

interface GuardrailsRow {
  live_enabled: boolean;
  max_trade_usd: string;
  daily_cap_usd: string;
  approval_above_usd: string;
}

interface LiveOrderRow {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  notional_usd: string | null;
  qty: string;
  status: string;
  approval_status: string;
  gateway_order_id: string | null;
  error: { code?: string; message?: string } | null;
  created_at: string;
}

interface LiveStatusWire {
  executeEnabled: boolean;
  spend: { todayUsd: string; dailyCapUsd: string; hardMaxUsd: string };
  gateway: {
    userId: string;
    solanaAddress: string | null;
    usdcBalance: string;
    chain: string;
  } | null;
  error: string | null;
}

async function LiveBody({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await getCurrentUser();
  const params = await searchParams;

  const supabase = await createServerSupabase();

  const guardrailsRes = await supabase
    .from("guardrails")
    .select("live_enabled,max_trade_usd::text,daily_cap_usd::text,approval_above_usd::text")
    .maybeSingle<GuardrailsRow>();

  const ordersRes = await supabase
    .from("live_orders")
    .select(
      "id,symbol,side,notional_usd::text,qty::text,status,approval_status,gateway_order_id,error,created_at",
    )
    .order("created_at", { ascending: false })
    .limit(20);

  const { status, fetchError } = await fetchLiveStatus(supabase);

  const saved = params.saved === "1";
  const errorMessage = typeof params.error === "string" ? params.error : null;
  const orders = (ordersRes.data ?? []) as LiveOrderRow[];
  const guardrails = guardrailsRes.data ?? null;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-6">
      {saved ? <Banner tone="emerald">Saved.</Banner> : null}
      {errorMessage ? <Banner tone="red">{errorMessage}</Banner> : null}

      {status && !status.executeEnabled ? (
        <Banner tone="amber">
          Execution is <strong>disabled</strong> on this deployment. Orders are quoted and signed
          against True Markets, then stopped before the execute call — no money moves.
        </Banner>
      ) : null}

      <FundingCard status={status} fetchError={fetchError} />

      {guardrailsRes.error ? (
        <p role="alert" className="text-sm text-red-400">
          Could not load guardrails: {guardrailsRes.error.message}
        </p>
      ) : guardrails ? (
        <GuardrailsCard guardrails={guardrails} status={status} />
      ) : (
        <p className="text-sm text-neutral-500">
          No guardrails row yet. The signup trigger creates one; if this persists, migration 0007
          has not been applied.
        </p>
      )}

      <OrdersCard orders={orders} error={ordersRes.error?.message ?? null} />
    </div>
  );
}

/**
 * Fetches the API's live status, forwarding the session token. The API is the
 * only authority on the wallet and the execution switch; this page never guesses.
 */
async function fetchLiveStatus(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
): Promise<{ status: LiveStatusWire | null; fetchError: string | null }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) return { status: null, fetchError: null };

  const apiUrl = process.env.NEXT_PUBLIC_KIVYR_API_URL ?? "http://localhost:8787";
  try {
    const response = await fetch(`${apiUrl}/live/status`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      return { status: null, fetchError: body.message ?? `API returned ${response.status}.` };
    }
    return { status: (await response.json()) as LiveStatusWire, fetchError: null };
  } catch {
    return { status: null, fetchError: "could not reach the API. Is it running?" };
  }
}

function Banner({
  tone,
  children,
}: {
  tone: "emerald" | "red" | "amber";
  children: React.ReactNode;
}) {
  const style =
    tone === "emerald"
      ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-400"
      : tone === "red"
        ? "border-red-600/40 bg-red-500/10 text-red-400"
        : "border-amber-600/40 bg-amber-500/10 text-amber-400";
  return (
    <p
      role={tone === "red" ? "alert" : undefined}
      className={`rounded-md border px-3 py-2 text-sm ${style}`}
    >
      {children}
    </p>
  );
}

function FundingCard({
  status,
  fetchError,
}: {
  status: LiveStatusWire | null;
  fetchError: string | null;
}) {
  return (
    <Card title="Funding">
      {fetchError ? (
        <p role="alert" className="text-sm text-red-400">
          Could not reach the Kivyr API: {fetchError}
        </p>
      ) : status?.gateway ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-neutral-500">USDC balance</p>
            <p className="mt-1 font-mono text-xl text-neutral-900">
              {fmtUsd(status.gateway.usdcBalance)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-neutral-500">
              Deposit · {status.gateway.chain}
            </p>
            <p className="mt-1 break-all font-mono text-xs text-neutral-700">
              {status.gateway.solanaAddress ?? "provisioning…"}
            </p>
          </div>
        </div>
      ) : (
        <p className="py-4 text-center font-mono text-xs uppercase tracking-wide text-neutral-400">
          No gateway wallet
        </p>
      )}
    </Card>
  );
}

function GuardrailsCard({
  guardrails,
  status,
}: {
  guardrails: GuardrailsRow;
  status: LiveStatusWire | null;
}) {
  return (
    <Card
      title="Guardrails"
      action={
        status ? (
          <p className="font-mono text-[11px] text-neutral-500">
            {fmtUsd(status.spend.todayUsd)} / {fmtUsd(status.spend.dailyCapUsd)} today
          </p>
        ) : null
      }
    >
      <form action={updateGuardrails} className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-neutral-500">Max per trade (USD)</span>
          <input
            name="max_trade_usd"
            inputMode="decimal"
            defaultValue={guardrails.max_trade_usd}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-neutral-500">Daily cap (USD)</span>
          <input
            name="daily_cap_usd"
            inputMode="decimal"
            defaultValue={guardrails.daily_cap_usd}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-neutral-500">Approve above (USD)</span>
          <input
            name="approval_above_usd"
            inputMode="decimal"
            defaultValue={guardrails.approval_above_usd}
            className={inputClass}
          />
        </label>

        <label className="flex items-center gap-2.5 text-sm sm:col-span-3">
          <input
            type="checkbox"
            name="live_enabled"
            defaultChecked={guardrails.live_enabled}
            className="size-4 accent-neutral-900"
          />
          <span className="text-neutral-700">Live trading enabled</span>
        </label>

        <div className="sm:col-span-3">
          <button type="submit" className={btnPrimary}>
            Save
          </button>
        </div>
      </form>
    </Card>
  );
}

function OrdersCard({ orders, error }: { orders: LiveOrderRow[]; error: string | null }) {
  return (
    <Card title="Live orders">
      {error ? (
        <p role="alert" className="text-sm text-red-400">
          Could not load live orders: {error}
        </p>
      ) : orders.length === 0 ? (
        <p className="py-6 text-center font-mono text-xs uppercase tracking-wide text-neutral-400">
          No live orders
        </p>
      ) : (
        <ul className="divide-y divide-neutral-200">
          {orders.map((order) => {
            const pending = order.status === "pending_approval";
            return (
              <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        order.side === "buy"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : "bg-red-500/10 text-red-400"
                      }`}
                    >
                      {order.side}
                    </span>
                    <span className="font-medium text-neutral-900">{order.symbol}</span>
                    <span className="font-mono text-xs text-neutral-500">
                      {order.notional_usd ? fmtUsd(order.notional_usd) : "—"} · ~{fmtQty(order.qty)}
                    </span>
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-neutral-500">
                    {fmtClock(order.created_at)}
                  </p>
                  {order.error?.code ? (
                    <p className="mt-1 text-xs text-red-400">
                      {order.error.code}
                      {order.error.message ? ` — ${order.error.message}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <OrderStatusBadge status={order.status} />
                  {pending ? <LiveOrderActions orderId={order.id} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function OrderStatusBadge({ status }: { status: string }) {
  const style =
    status === "filled"
      ? "bg-emerald-500/10 text-emerald-400"
      : status === "rejected" || status === "failed"
        ? "bg-red-500/10 text-red-400"
        : status === "canceled"
          ? "bg-neutral-200 text-neutral-600"
          : "bg-amber-500/10 text-amber-400";
  return <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${style}`}>{status}</span>;
}

function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-6">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="rounded-lg border border-neutral-200 p-4">
          <div className="h-4 w-24 animate-pulse rounded bg-neutral-100" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 3 }).map((__, j) => (
              <div key={j} className="h-9 w-full animate-pulse rounded bg-neutral-100" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
