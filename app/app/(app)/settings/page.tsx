import { Suspense } from "react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { revokeAgentToken, updateSettings } from "./actions";
import { fmtClock, fmtDay } from "../dashboard/format";
import { btnGhost, btnPrimary, Card, inputClass, PageHeader } from "@/components/dashboard/ui";
import { IconConnect } from "@/components/dashboard/icons";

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
    <main className="flex-1">
      <PageHeader title="Settings" />
      <Suspense fallback={<Skeleton />}>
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
  await getCurrentUser();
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
    <div className="mx-auto w-full max-w-3xl space-y-4 p-6">
      {saved ? (
        <p className="rounded-md border border-emerald-600/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-400">
          Saved.
        </p>
      ) : null}
      {errorMessage ? (
        <p
          role="alert"
          className="rounded-md border border-red-600/40 bg-red-500/10 px-3 py-2 text-sm text-red-400"
        >
          {errorMessage}
        </p>
      ) : null}

      {accountRes.error ? (
        <p role="alert" className="text-sm text-red-400">
          Could not load settings: {accountRes.error.message}
        </p>
      ) : accountRes.data ? (
        <Card title="Realism">
          <form action={updateSettings} className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-neutral-500">Slippage (bps)</span>
              <input
                type="number"
                name="slippage_bps"
                min={0}
                max={1000}
                step={1}
                defaultValue={accountRes.data.slippage_bps}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-neutral-500">Fee (bps)</span>
              <input
                type="number"
                name="fee_bps"
                min={0}
                max={1000}
                step={1}
                defaultValue={accountRes.data.fee_bps}
                className={inputClass}
              />
            </label>
            <div className="sm:col-span-2">
              <button type="submit" className={btnPrimary}>
                Save
              </button>
            </div>
          </form>
        </Card>
      ) : (
        <p className="text-sm text-neutral-500">
          No paper account yet. The signup trigger creates one; if this persists,
          migration 0007 has not been applied.
        </p>
      )}

      <Card
        title="Agents"
        action={
          <Link href="/link" className={`${btnGhost} gap-1.5`}>
            <IconConnect className="size-4" />
            Connect
          </Link>
        }
      >
        {tokenRes.error ? (
          <p role="alert" className="text-sm text-red-400">
            Could not load agents: {tokenRes.error.message}
          </p>
        ) : tokens.length === 0 ? (
          <p className="py-6 text-center font-mono text-xs uppercase tracking-wide text-neutral-400">
            No agents connected
          </p>
        ) : (
          <ul className="divide-y divide-neutral-200">
            {tokens.map((token) => {
              const revoked = Boolean(token.revoked_at);
              return (
                <li
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm">
                      <span className="font-medium text-neutral-900">{token.name}</span>
                      <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-neutral-600">
                        {token.token_prefix}…
                      </span>
                      {revoked ? (
                        <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-xs text-red-400">
                          revoked
                        </span>
                      ) : (
                        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs text-emerald-400">
                          active
                        </span>
                      )}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-neutral-500">
                      {fmtDay(token.created_at)} ·{" "}
                      {token.last_used_at ? fmtClock(token.last_used_at) : "never used"}
                    </p>
                  </div>
                  {revoked ? (
                    <span className="font-mono text-[11px] text-neutral-500">
                      revoked {fmtDay(token.revoked_at!)}
                    </span>
                  ) : (
                    <form action={revokeAgentToken}>
                      <input type="hidden" name="id" value={token.id} />
                      <button type="submit" className={btnGhost}>
                        Revoke
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-6">
      {Array.from({ length: 2 }).map((_, i) => (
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
