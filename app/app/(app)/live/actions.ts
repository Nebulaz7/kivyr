"use server";

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

/**
 * Guardrails are the one live-trading thing the browser may write.
 *
 * `0006_live.sql` grants `select, update` on the caller's own row and RLS pins
 * the row to its owner, so this action cannot touch another user's limits. It
 * still validates locally first to give a readable message instead of a Postgres
 * constraint error. Nothing here places an order or moves money.
 */

/** A positive USD amount, up to 2 decimals, returned as the string the user typed. */
function parsePositiveUsd(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return Number(trimmed) > 0 ? trimmed : null;
}

/** Same, but zero is allowed — the approval threshold may be "approve nothing". */
function parseNonNegativeUsd(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return trimmed;
}

export async function updateGuardrails(formData: FormData): Promise<void> {
  const maxTradeUsd = parsePositiveUsd(formData.get("max_trade_usd"));
  const dailyCapUsd = parsePositiveUsd(formData.get("daily_cap_usd"));
  const approvalAboveUsd = parseNonNegativeUsd(formData.get("approval_above_usd"));
  const liveEnabled = formData.get("live_enabled") === "on";

  if (maxTradeUsd === null || dailyCapUsd === null || approvalAboveUsd === null) {
    redirect(
      "/live?error=" +
        encodeURIComponent("Use positive USD amounts with at most 2 decimals. Approval may be 0."),
    );
  }

  // Mirrors the table's `guardrails_max_within_daily` check with a kinder message.
  if (Number(maxTradeUsd) > Number(dailyCapUsd)) {
    redirect("/live?error=" + encodeURIComponent("Per-trade limit cannot exceed the daily cap."));
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("guardrails")
    .update({
      live_enabled: liveEnabled,
      max_trade_usd: maxTradeUsd,
      daily_cap_usd: dailyCapUsd,
      approval_above_usd: approvalAboveUsd,
    })
    .eq("user_id", user.id);

  if (error) redirect("/live?error=" + encodeURIComponent(error.message));
  redirect("/live?saved=1");
}
