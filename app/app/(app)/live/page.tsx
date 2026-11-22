import { Suspense } from "react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { fmtClock, fmtQty, fmtUsd } from "../dashboard/format";
import { updateGuardrails } from "./actions";
import { LiveOrderActions } from "./actions-client";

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
    <main className="mx-auto w-full max-w-4xl px-6 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Live trading</h1>
        <Link href="/dashboard" className="text-sm text-neutral-600 hover:text-neutral-900">
          ← Back to desk
        </Link>
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-neutral-500">Loading live desk…</p>}>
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
  const user = await getCurrentUser();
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
    <div className="mt-6 flex flex-col gap-6">
      <p className="text-sm text-neutral-600">
        Signed in as <span className="font-medium text-neutral-900">{user.email ?? user.id}</span>
      </p>

      {saved ? <Banner tone="emerald">Saved.</Banner> : null}
      {errorMessage ? <Banner tone="red">{errorMessage}</Banner> : null}

      {status && !status.executeEnabled ? (
        <Banner tone="amber">
          Execution is <strong>disabled</strong> on this deployment. Live orders are quoted and
          signed against True Markets, then stopped before the execute call — no money moves. Set{" "}
          <code className="font-mono">KIVYR_LIVE_EXECUTE=1</code> on the API to enable real
          execution.
        </Banner>
      ) : null}

      <FundingCard status={status} fetchError={fetchError} />

      {guardrailsRes.error ? (
        <p role="alert" className="text-sm text-red-600">
          Could not load guardrails: {guardrailsRes.error.message}
        </p>
      ) : guardrails ? (
        <GuardrailsCard guardrails={guardrails} status={status} />
      ) : (
        <p className="text-sm text-neutral-600">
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
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : tone === "red"
        ? "border-red-200 bg-red-50 text-red-800"
        : "border-amber-200 bg-amber-50 text-amber-900";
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
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="text-sm font-medium text-neutral-900">Funding</h2>
      <p className="mt-1 text-xs text-neutral-500">
        True Markets settles live trades from a USDC balance on Solana. Deposit USDC to this
        address to trade live.
      </p>

      {fetchError ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          Could not reach the Kivyr API: {fetchError}
        </p>
      ) : status?.gateway ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-neutral-500">USDC balance</p>
            <p className="mt-1 font-mono text-base">{fmtUsd(status.gateway.usdcBalance)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-neutral-500">
              Deposit address ({status.gateway.chain})
            </p>
            <p className="mt-1 break-all font-mono text-xs text-neutral-700">
              {status.gateway.solanaAddress ?? "provisioning…"}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-neutral-500">No Gateway wallet yet.</p>
      )}
    </section>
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
    <section className="rounded-lg border border-neutral-200 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-neutral-900">Guardrails</h2>
        {status ? (
          <p className="text-xs text-neutral-500">
            Spent today {fmtUsd(status.spend.todayUsd)} of {fmtUsd(status.spend.dailyCapUsd)} ·
            hard cap {fmtUsd(status.spend.hardMaxUsd)}/trade
          </p>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        Agents cannot change these. The API enforces them before any Gateway order.
      </p>

      <form action={updateGuardrails} className="mt-4 grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-neutral-700">Max per trade (USD)</span>
          <input
            name="max_trade_usd"
            inputMode="decimal"
            defaultValue={guardrails.max_trade_usd}
            className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-neutral-700">Daily cap (USD)</span>
          <input
            name="daily_cap_usd"
            inputMode="decimal"
            defaultValue={guardrails.daily_cap_usd}
            className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-neutral-700">Approve above (USD)</span>
          <input
            name="approval_above_usd"
            inputMode="decimal"
            defaultValue={guardrails.approval_above_usd}
            className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" name="live_enabled" defaultChecked={guardrails.live_enabled} />
          <span className="text-neutral-700">
            Live trading enabled (off means every live order is rejected)
          </span>
        </label>

        <div className="sm:col-span-3">
          <button
            type="submit"
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-inverse hover:bg-neutral-800"
          >
            Save guardrails
          </button>
        </div>
      </form>
    </section>
  );
}

function OrdersCard({ orders, error }: { orders: LiveOrderRow[]; error: string | null }) {
  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium text-neutral-900">Live orders</h2>
        <p className="text-xs text-neutral-400">latest 20</p>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          Could not load live orders: {error}
        </p>
      ) : orders.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">
          No live orders yet. Point an agent at <code className="font-mono">request_live_order</code>.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 text-sm">
          {orders.map((order) => {
            const pending = order.status === "pending_approval";
            return (
              <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                        order.side === "buy"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {order.side}
                    </span>
                    <span className="font-medium text-neutral-900">{order.symbol}</span>
                    <span className="font-mono text-xs text-neutral-500">
                      {order.notional_usd ? fmtUsd(order.notional_usd) : "—"} · ~{fmtQty(order.qty)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-400">{fmtClock(order.created_at)}</p>
                  {order.error?.code ? (
                    <p className="mt-0.5 text-xs text-red-600">
                      {order.error.code}
                      {order.error.message ? ` — ${order.error.message}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <OrderStatusBadge status={order.status} />
                  {pending ? <LiveOrderActions orderId={order.id} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function OrderStatusBadge({ status }: { status: string }) {
  const style =
    status === "filled"
      ? "bg-emerald-50 text-emerald-700"
      : status === "rejected" || status === "failed"
        ? "bg-red-50 text-red-700"
        : status === "canceled"
          ? "bg-neutral-100 text-neutral-600"
          : "bg-amber-50 text-amber-700";
  return <span className={`rounded px-1.5 py-0.5 text-xs ${style}`}>{status}</span>;
}
