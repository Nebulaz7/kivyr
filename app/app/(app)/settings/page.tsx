import { Suspense } from "react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { revokeAgentToken, updateSettings } from "./actions";
import { fmtClock, fmtDay } from "../dashboard/format";

/**
 * Account settings and agent access. Both live here because they are the two
 * things a user can change without an agent: their realism knobs, and which
 * machines are allowed to trade for them.
 *
 * The session and query-string reads sit behind <Suspense>, same rule as every
 * other authenticated page under Cache Components.
 */
export default function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <Link href="/dashboard" className="text-sm text-neutral-600 hover:text-neutral-900">
          ← Back to desk
        </Link>
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-neutral-500">Loading settings…</p>}>
        <SettingsBody searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

type TokenRow = {
  id: string;
  name: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

async function SettingsBody({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;

  const supabase = await createServerSupabase();

  const accountRes = await supabase
    .from("paper_accounts")
    .select("slippage_bps,fee_bps")
    .maybeSingle<{ slippage_bps: number; fee_bps: number }>();

  // Never select token_hash: the browser only ever needs the prefix.
  const tokenRes = await supabase
    .from("agent_tokens")
    .select("id,name,token_prefix,last_used_at,revoked_at,created_at")
    .order("created_at", { ascending: false });
  const tokens = (tokenRes.data ?? []) as TokenRow[];

  const saved = params.saved === "1";
  const errorMessage = typeof params.error === "string" ? params.error : null;

  return (
    <div className="mt-6 flex flex-col gap-6">
      <p className="text-sm text-neutral-600">
        Signed in as <span className="font-medium text-neutral-900">{user.email ?? user.id}</span>
      </p>

      {saved ? (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Saved.
        </p>
      ) : null}
      {errorMessage ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {errorMessage}
        </p>
      ) : null}

      {accountRes.error ? (
        <p role="alert" className="text-sm text-red-600">
          Could not load settings: {accountRes.error.message}
        </p>
      ) : accountRes.data ? (
        <section className="rounded-lg border border-neutral-200 p-4">
          <h2 className="text-sm font-medium text-neutral-900">Realism</h2>
          <p className="mt-1 text-xs text-neutral-500">
            Snapshotted onto every order, so changing them never rewrites history.
          </p>
          <form action={updateSettings} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-neutral-700">Slippage (bps)</span>
              <input
                type="number"
                name="slippage_bps"
                min={0}
                max={1000}
                step={1}
                defaultValue={accountRes.data.slippage_bps}
                className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm"
              />
              <span className="text-xs text-neutral-400">
                Buys fill above mid, sells below, by this much.
              </span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-neutral-700">Fee (bps)</span>
              <input
                type="number"
                name="fee_bps"
                min={0}
                max={1000}
                step={1}
                defaultValue={accountRes.data.fee_bps}
                className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-sm"
              />
              <span className="text-xs text-neutral-400">
                Charged on notional, both directions.
              </span>
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-inverse hover:bg-neutral-800"
              >
                Save settings
              </button>
            </div>
          </form>
        </section>
      ) : (
        <p className="text-sm text-neutral-600">
          No paper account yet. The signup trigger creates one; if this persists,
          migration 0007 has not been applied.
        </p>
      )}

      <section className="rounded-lg border border-neutral-200 p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-neutral-900">Agent tokens</h2>
          <Link href="/link" className="text-xs text-neutral-500 hover:text-neutral-900">
            Connect an agent →
          </Link>
        </div>

        {tokenRes.error ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            Could not load tokens: {tokenRes.error.message}
          </p>
        ) : tokens.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500">
            No agents yet. Run <code className="font-mono">kivyr login</code> in a terminal,
            then approve the code here.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-neutral-100 text-sm">
            {tokens.map((token) => {
              const revoked = Boolean(token.revoked_at);
              return (
                <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2">
                      <span className="font-medium text-neutral-900">{token.name}</span>
                      <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-neutral-600">
                        {token.token_prefix}…
                      </span>
                      {revoked ? (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">
                          revoked
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                          active
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      created {fmtDay(token.created_at)} · last used{" "}
                      {token.last_used_at ? fmtClock(token.last_used_at) : "never"}
                    </p>
                  </div>
                  {revoked ? (
                    <span className="text-xs text-neutral-400">revoked {fmtDay(token.revoked_at!)}</span>
                  ) : (
                    <form action={revokeAgentToken}>
                      <input type="hidden" name="id" value={token.id} />
                      <button
                        type="submit"
                        className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50"
                      >
                        Revoke
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
