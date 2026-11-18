import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { signOut } from "./actions";

/**
 * Protected page. The session read happens at request time, so it sits behind a
 * <Suspense> boundary; everything outside it can prerender into the static
 * shell. This is required with Cache Components enabled — reading cookies
 * outside a boundary is a build error.
 */
export default function DashboardPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-neutral-500">Loading your account…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

type PaperAccountRow = {
  cash_balance: string;
  starting_balance: string;
  slippage_bps: number;
  fee_bps: number;
};

async function Account() {
  const user = await getCurrentUser();
  const supabase = await createServerSupabase();

  // No user filter: RLS restricts this to the caller's own account.
  const { data, error } = await supabase
    .from("paper_accounts")
    .select("cash_balance, starting_balance, slippage_bps, fee_bps")
    .maybeSingle<PaperAccountRow>();

  return (
    <div className="mt-6 flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-neutral-600">{user.email}</p>
        <form action={signOut}>
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50"
          >
            Sign out
          </button>
        </form>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          Could not load your paper account: {error.message}
        </p>
      ) : data ? (
        <dl className="grid grid-cols-2 gap-4 rounded-lg border border-neutral-200 p-4 text-sm sm:grid-cols-4">
          <Field label="Cash" value={formatUsd(data.cash_balance)} />
          <Field label="Starting" value={formatUsd(data.starting_balance)} />
          <Field label="Slippage" value={`${data.slippage_bps} bps`} />
          <Field label="Fee" value={`${data.fee_bps} bps`} />
        </dl>
      ) : (
        <p className="text-sm text-neutral-600">
          No paper account yet. The signup trigger creates one; if this persists,
          migration 0007 has not been applied.
        </p>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-neutral-500">{label}</dt>
      <dd className="mt-1 font-mono text-sm">{value}</dd>
    </div>
  );
}

function formatUsd(amount: string): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) return amount;
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}
