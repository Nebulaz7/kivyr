import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { RealtimeRefresh } from "./realtime-refresh";
import { loadDashboard, type OrderView, type PositionView, type SessionView, type SnapshotView } from "./data";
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
import { EquityChart, type EquityPoint } from "@/components/dashboard/equity-chart";
import { DashboardSkeleton } from "@/components/dashboard/skeleton";
import { IconTrend } from "@/components/dashboard/icons";

/**
 * The paper desk. Reads Supabase directly under RLS behind one Suspense
 * boundary (Cache Components forbids reading cookies outside one at prerender).
 */
export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const user = await getCurrentUser();
  const data = await loadDashboard();

  const topBar = (
    <header className="flex h-14 items-center justify-between border-b border-neutral-200 px-6">
      <h1 className="text-sm font-medium text-neutral-900">Paper desk</h1>
      <RealtimeRefresh accountId={data.account?.id} />
    </header>
  );

  if (data.error) {
    return (
      <main className="flex-1">
        {topBar}
        <p role="alert" className="p-6 text-sm text-red-600">
          Could not load your paper account: {data.error}
        </p>
      </main>
    );
  }

  if (!data.account) {
    return (
      <main className="flex-1">
        {topBar}
        <p className="p-6 text-sm text-neutral-600">
          No paper account yet. The signup trigger creates one; if this persists, migration 0007
          has not been applied.
        </p>
      </main>
    );
  }

  const m = data.metrics;
  const points = equityPoints(data.snapshots, Number(data.account.starting));

  const stats = [
    { label: "Cash", value: fmtUsd(m.cash) },
    { label: "Market value", value: fmtUsd(m.marketValue) },
    { label: "Unrealized", value: fmtSignedUsd(m.unrealized), tone: m.unrealized },
    { label: "Realized", value: fmtSignedUsd(m.realized), tone: m.realized },
  ];

  return (
    <main className="flex-1">
      {topBar}
      <div className="space-y-4 p-6">
        <section className="rounded-lg border border-neutral-200 p-6">
          <p className="text-[11px] uppercase tracking-wide text-neutral-500">Equity</p>
          <p className="mt-2 font-display text-[clamp(2.2rem,5vw,3.5rem)] font-semibold leading-none tracking-tight text-neutral-900">
            {fmtUsd(m.equity)}
          </p>
          <div className={`mt-3 flex items-center gap-1.5 text-sm ${toneClass(m.returnUsd)}`}>
            <IconTrend up={m.returnUsd >= 0} className="size-4" />
            <span className="font-mono">{fmtSignedUsd(m.returnUsd)}</span>
            <span className="font-mono text-neutral-500">({fmtPct(m.returnPct)})</span>
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-lg border border-neutral-200 p-3">
              <p className="text-[11px] uppercase tracking-wide text-neutral-500">{stat.label}</p>
              <p
                className={`mt-1.5 font-mono text-[15px] ${
                  stat.tone === undefined ? "text-neutral-900" : toneClass(stat.tone)
                }`}
              >
                {stat.value}
              </p>
            </div>
          ))}
        </section>

        <section className="rounded-lg border border-neutral-200 p-4">
          <EquityChart points={points} />
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <PositionsTable positions={data.openPositions} />
          <ActivityFeed orders={data.orders} />
        </div>

        <Sessions sessions={data.sessions} />
      </div>
    </main>
  );
}

/** Snapshots are oldest-first; seed the curve with the starting balance. */
function equityPoints(snapshots: SnapshotView[], starting: number): EquityPoint[] {
  const points: EquityPoint[] = [];
  let last = -Infinity;
  for (const snapshot of snapshots) {
    const raw = Math.floor(Date.parse(snapshot.ts) / 1000);
    const value = Number(snapshot.equity);
    if (!Number.isFinite(raw) || !Number.isFinite(value)) continue;
    const time = raw <= last ? last + 1 : raw;
    points.push({ time, value });
    last = time;
  }
  if (points.length > 0) {
    points.unshift({ time: points[0]!.time - 60, value: starting });
  }
  return points;
}

function PositionsTable({ positions }: { positions: PositionView[] }) {
  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="mb-3 text-sm font-medium text-neutral-900">Positions</h2>
      {positions.length === 0 ? (
        <p className="py-8 text-center font-mono text-xs uppercase tracking-wide text-neutral-400">
          Flat
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-neutral-500">
              <th className="pb-2 font-medium">Symbol</th>
              <th className="pb-2 text-right font-medium">Qty</th>
              <th className="pb-2 text-right font-medium">Avg</th>
              <th className="pb-2 text-right font-medium">Realized</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {positions.map((position) => {
              const qty = Number(position.qty);
              return (
                <tr key={position.symbol} className="border-t border-neutral-100">
                  <td className="py-2 font-sans font-medium text-neutral-900">{position.symbol}</td>
                  <td className={`py-2 text-right ${qty < 0 ? "text-red-600" : "text-emerald-600"}`}>
                    {fmtQty(qty)}
                  </td>
                  <td className="py-2 text-right text-neutral-700">{fmtPrice(position.avgPrice)}</td>
                  <td className={`py-2 text-right ${toneClass(position.realizedPnl)}`}>
                    {fmtSignedUsd(position.realizedPnl)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ActivityFeed({ orders }: { orders: OrderView[] }) {
  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="mb-3 text-sm font-medium text-neutral-900">Activity</h2>
      {orders.length === 0 ? (
        <p className="py-8 text-center font-mono text-xs uppercase tracking-wide text-neutral-400">
          No orders
        </p>
      ) : (
        <ul className="divide-y divide-neutral-100">
          {orders.map((order) => (
            <li key={order.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`font-mono text-[10px] uppercase ${
                    order.side === "buy" ? "text-emerald-600" : "text-red-600"
                  }`}
                >
                  {order.side}
                </span>
                <span className="font-medium text-neutral-900">{order.symbol}</span>
                <span className="font-mono text-xs text-neutral-500">{fmtQty(order.qty)}</span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-mono text-[11px] text-neutral-400">
                  {fmtClock(order.createdAt)}
                </span>
                <StatusDot status={order.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusDot({ status }: { status: string }) {
  const color =
    status === "filled"
      ? "bg-emerald-500"
      : status === "rejected" || status === "canceled" || status === "expired"
        ? "bg-red-500"
        : "bg-amber-500";
  return <span className={`size-2 rounded-full ${color}`} title={status} />;
}

function Sessions({ sessions }: { sessions: SessionView[] }) {
  if (sessions.length === 0) return null;

  return (
    <section className="rounded-lg border border-neutral-200 p-4">
      <h2 className="mb-3 text-sm font-medium text-neutral-900">Sessions</h2>
      <ul className="divide-y divide-neutral-100">
        {sessions.map((session) => (
          <li
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
          >
            <div className="flex items-center gap-2">
              <StatusDot status={session.status} />
              <span className="text-neutral-700">{fmtDay(session.startedAt)}</span>
              <span className="font-mono text-xs text-neutral-400">
                {fmtClock(session.startedAt)} → {fmtClock(session.endsAt)}
              </span>
            </div>
            {session.report ? (
              <div className={`flex items-center gap-4 font-mono text-xs ${toneClass(session.report.totalReturnUsd)}`}>
                <span>
                  {fmtSignedUsd(session.report.totalReturnUsd)} ({fmtPct(session.report.totalReturnPct)})
                </span>
                <span className="text-neutral-500">
                  {session.report.wins}W / {session.report.losses}L
                </span>
                <span className="text-neutral-500">DD {fmtPct(session.report.maxDrawdownPct)}</span>
              </div>
            ) : (
              <span className="font-mono text-xs uppercase text-neutral-400">running</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
