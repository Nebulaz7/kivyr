import { Suspense } from "react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "./actions";
import { RealtimeRefresh } from "./realtime-refresh";
import { loadDashboard, type OrderView, type PositionView, type SessionView } from "./data";
import {
  fmtClock,
  fmtDay,
  fmtPct,
  fmtPrice,
  fmtQty,
  fmtSignedUsd,
  fmtUsd,
  toneClass,
} from "./format";
import { Sparkline } from "./sparkline";

/**
 * The paper desk. Everything here reads Supabase directly under RLS, so there is
 * no API hop and no second copy of the money math; the session read and every
 * query sit behind a <Suspense> boundary because Cache Components forbids
 * reading cookies outside one during prerender.
 */
export default function DashboardPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <Suspense
        fallback={<p className="mt-6 text-sm text-neutral-500">Loading your account…</p>}
      >
        <Dashboard />
      </Suspense>
    </main>
  );
}

async function Dashboard() {
  const user = await getCurrentUser();
  const data = await loadDashboard();

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Paper desk</h1>
        <p className="text-sm text-neutral-500">{user.email ?? user.id}</p>
      </div>
      <div className="flex items-center gap-3">
        <Link href="/live" className="text-sm text-neutral-600 hover:text-neutral-900">
          Live trading
        </Link>
        <Link href="/link" className="text-sm text-neutral-600 hover:text-neutral-900">
          Connect agent
        </Link>
        <Link href="/settings" className="text-sm text-neutral-600 hover:text-neutral-900">
          Settings
        </Link>
        <RealtimeRefresh accountId={data.account?.id} />
        <form action={signOut}>
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );

  if (data.error) {
    return (
      <div>
        {header}
        <p role="alert" className="mt-6 text-sm text-red-600">
          Could not load your paper account: {data.error}
        </p>
      </div>
    );
  }

  if (!data.account) {
    return (
      <div>
        {header}
        <p className="mt-6 text-sm text-neutral-600">
          No paper account yet. The signup trigger creates one; if this persists,
          migration 0007 has not been applied.
        </p>
      </div>
    );
  }

  const m = data.metrics;
  const equitySeries = [m.starting, ...data.snapshots.map((point) => Number(point.equity))];

  return (
    <div>
      {header}

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Cash" value={fmtUsd(m.cash)} />
        <Stat label="Equity" value={fmtUsd(m.equity)} hint={`as of ${fmtClock(m.latestTs)}`} />
        <Stat label="Return" value={fmtSignedUsd(m.returnUsd)} hint={fmtPct(m.returnPct)} tone={m.returnUsd} />
        <Stat label="Market value" value={fmtUsd(m.marketValue)} />
        <Stat label="Unrealized" value={fmtSignedUsd(m.unrealized)} tone={m.unrealized} />
        <Stat label="Realized" value={fmtSignedUsd(m.realized)} tone={m.realized} />
      </section>

      <section className="mt-6 rounded-lg border border-neutral-200 p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-neutral-900">Equity</h2>
          <p className="text-xs text-neutral-500">
            Peak {fmtUsd(m.peak)} · Trough {fmtUsd(m.trough)} · Max drawdown{" "}
            <span className={toneClass(-m.drawdownPct)}>{fmtPct(m.drawdownPct)}</span>
          </p>
        </div>
        <div className="mt-3">
          <Sparkline values={equitySeries} />
        </div>
        <p className="mt-2 text-xs text-neutral-400">
          {data.snapshots.length} snapshot{data.snapshots.length === 1 ? "" : "s"} ·
          marked by the worker every 30 seconds
        </p>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <PositionsTable positions={data.openPositions} />
        <ActivityFeed orders={data.orders} />
      </div>

      <Sessions sessions={data.sessions} />
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: number;
}) {
  return (
    <div className="rounded-lg border border-neutral-200 p-3">
      <p className="text-xs uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`mt-1 font-mono text-base ${tone === undefined ? "" : toneClass(tone)}`}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-neutral-400">{hint}</p> : null}
    </div>
  );
}

function SectionCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium text-neutral-900">{title}</h2>
        {hint ? <p className="text-xs text-neutral-400">{hint}</p> : null}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function PositionsTable({ positions }: { positions: PositionView[] }) {
  return (
    <SectionCard title="Positions" hint={`${positions.length} open`}>
      {positions.length === 0 ? (
        <p className="text-sm text-neutral-500">
          Flat. Point an agent at this account and it will show up here.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-neutral-500">
              <th className="pb-2 font-medium">Symbol</th>
              <th className="pb-2 font-medium">Side</th>
              <th className="pb-2 text-right font-medium">Qty</th>
              <th className="pb-2 text-right font-medium">Avg</th>
              <th className="pb-2 text-right font-medium">Realized</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {positions.map((position) => {
              const qty = Number(position.qty);
              const short = qty < 0;
              return (
                <tr key={position.symbol} className="border-t border-neutral-100">
                  <td className="py-2 font-sans font-medium text-neutral-900">
                    {position.symbol}
                    {!position.liveSupported ? (
                      <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 align-middle text-[10px] font-medium uppercase tracking-wide text-neutral-500">
                        paper only
                      </span>
                    ) : position.beta ? (
                      <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 align-middle text-[10px] font-medium uppercase tracking-wide text-amber-700">
                        beta
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-sans ${
                        short
                          ? "bg-red-50 text-red-700"
                          : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {short ? "short" : "long"}
                    </span>
                  </td>
                  <td className="py-2 text-right">{fmtQty(Math.abs(qty))}</td>
                  <td className="py-2 text-right">{fmtPrice(position.avgPrice)}</td>
                  <td className={`py-2 text-right ${toneClass(position.realizedPnl)}`}>
                    {fmtSignedUsd(position.realizedPnl)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}

function ActivityFeed({ orders }: { orders: OrderView[] }) {
  return (
    <SectionCard title="Agent activity" hint="latest 15 orders">
      {orders.length === 0 ? (
        <p className="text-sm text-neutral-500">No orders yet.</p>
      ) : (
        <ul className="divide-y divide-neutral-100 text-sm">
          {orders.map((order) => (
            <li key={order.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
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
                    {fmtQty(order.qty)} · {order.type}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-neutral-400">{fmtClock(order.createdAt)}</p>
                {order.fill ? (
                  <p className="mt-0.5 font-mono text-xs text-neutral-500">
                    filled @ {fmtPrice(order.fill.fillPrice)} · fee {fmtUsd(order.fill.fee)}
                  </p>
                ) : order.rejection?.code ? (
                  <p className="mt-0.5 text-xs text-red-600">
                    {order.rejection.code}
                    {order.rejection.message ? ` — ${order.rejection.message}` : ""}
                  </p>
                ) : null}
              </div>
              <div className="shrink-0 text-right">
                <StatusBadge status={order.status} />
                {order.fill && Number(order.fill.realizedPnl) !== 0 ? (
                  <p className={`mt-1 font-mono text-xs ${toneClass(order.fill.realizedPnl)}`}>
                    {fmtSignedUsd(order.fill.realizedPnl)}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

function StatusBadge({ status }: { status: string }) {
  const style =
    status === "filled"
      ? "bg-emerald-50 text-emerald-700"
      : status === "rejected"
        ? "bg-red-50 text-red-700"
        : status === "canceled" || status === "expired"
          ? "bg-neutral-100 text-neutral-600"
          : "bg-amber-50 text-amber-700";
  return <span className={`rounded px-1.5 py-0.5 text-xs ${style}`}>{status}</span>;
}

function Sessions({ sessions }: { sessions: SessionView[] }) {
  return (
    <div className="mt-6">
      <SectionCard title="Sessions" hint="latest 5">
        {sessions.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No sessions yet. Start one from your agent with <code>start_session</code>.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-100 text-sm">
            {sessions.map((session) => (
              <li key={session.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={session.status} />
                    <span className="text-neutral-700">
                      {fmtDay(session.startedAt)}
                    </span>
                    <span className="font-mono text-xs text-neutral-400">
                      {fmtClock(session.startedAt)} → {fmtClock(session.endsAt)}
                    </span>
                  </div>
                  {session.report ? (
                    <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                      <span className={toneClass(session.report.totalReturnUsd)}>
                        {fmtSignedUsd(session.report.totalReturnUsd)} (
                        {fmtPct(session.report.totalReturnPct)})
                      </span>
                      <span className="text-neutral-500">
                        {session.report.wins}W / {session.report.losses}L (
                        {fmtPct(session.report.winRatePct, 0)})
                      </span>
                      <span className="text-neutral-500">
                        DD {fmtPct(session.report.maxDrawdownPct)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-neutral-400">in progress</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
