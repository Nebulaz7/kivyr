"use server";

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

/**
 * The only two columns a browser may write on `paper_accounts`, and the only
 * column it may write on `agent_tokens` (`revoked_at`). Both are enforced twice:
 * here, and by the column-level grants in migrations 0003 and 0005. If this
 * action tried to touch cash or a token hash, PostgREST would refuse it.
 */

function parseBps(value: FormDataEntryValue | null): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000) return null;
  return parsed;
}

export async function updateSettings(formData: FormData): Promise<void> {
  const slippageBps = parseBps(formData.get("slippage_bps"));
  const feeBps = parseBps(formData.get("fee_bps"));

  if (slippageBps === null || feeBps === null) {
    redirect("/settings?error=" + encodeURIComponent("Use whole bps between 0 and 1000."));
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // No id filter beyond the user: RLS pins the row to its owner.
  const { error } = await supabase
    .from("paper_accounts")
    .update({ slippage_bps: slippageBps, fee_bps: feeBps })
    .eq("user_id", user.id);

  if (error) redirect("/settings?error=" + encodeURIComponent(error.message));
  redirect("/settings?saved=1");
}

export async function revokeAgentToken(formData: FormData): Promise<void> {
  const id = formData.get("id");
  if (typeof id !== "string" || id.length === 0) {
    redirect("/settings?error=" + encodeURIComponent("Missing token id."));
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("agent_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id);

  if (error) redirect("/settings?error=" + encodeURIComponent(error.message));
  redirect("/settings?saved=1");
}
