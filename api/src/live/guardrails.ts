/**
 * Guardrails: the hard limits between an agent's intent and a real order.
 *
 * The tables and RLS live in `0006_live.sql`; this module only reads them and
 * decides whether a notional is allowed. Enforcement is deliberately in the API
 * and not in the dashboard: the browser may tune the knobs, but only this code
 * path can turn a request into a Gateway order, so a compromised dashboard still
 * cannot outspend the limits it shows.
 *
 * All money is a `Decimal`. A `number` anywhere in this file would be a bug.
 */
import { Decimal, dec, usd } from "@kivyr/engine";
import { select } from "../db/client.ts";

export interface Guardrails {
  liveEnabled: boolean;
  maxTradeUsd: string;
  dailyCapUsd: string;
  approvalAboveUsd: string;
}

/**
 * A ceiling independent of anything the user can set.
 *
 * Guardrails are user-owned and therefore fallible; this is the backstop that
 * holds even if someone sets their own per-trade limit to a thousand dollars.
 */
export const HARD_MAX_LIVE_USD = "50";

interface GuardrailsRow {
  live_enabled: boolean;
  max_trade_usd: string;
  daily_cap_usd: string;
  approval_above_usd: string;
}

export async function getGuardrails(userId: string): Promise<Guardrails | null> {
  const rows = await select<GuardrailsRow>("guardrails", {
    select: "live_enabled,max_trade_usd::text,daily_cap_usd::text,approval_above_usd::text",
    filters: { user_id: `eq.${userId}` },
    limit: 1,
  });

  const row = rows[0];
  if (!row) return null;
  return {
    liveEnabled: row.live_enabled,
    maxTradeUsd: row.max_trade_usd,
    dailyCapUsd: row.daily_cap_usd,
    approvalAboveUsd: row.approval_above_usd,
  };
}

/**
 * Today's live spend, summed from orders that actually reached Gateway.
 *
 * `rejected` orders never cost anything, and `pending_approval` has not been
 * sent, so neither counts. The day boundary is UTC to match Postgres `now()`,
 * which stamps `created_at`.
 */
export async function spentTodayUsd(userId: string, now = new Date()): Promise<string> {
  const startOfDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  const rows = await select<{ notional_usd: string | null }>("live_orders", {
    select: "notional_usd::text",
    filters: {
      user_id: `eq.${userId}`,
      status: "in.(submitted,filled)",
      created_at: `gte.${startOfDay.toISOString()}`,
    },
  });

  let total = new Decimal(0);
  for (const row of rows) {
    if (row.notional_usd) total = total.add(dec(row.notional_usd));
  }
  return usd(total);
}

export type GuardrailDecision =
  | { ok: true; requiresApproval: boolean }
  | { ok: false; code: string; message: string };

/**
 * Checks one notional against the four limits, in the order that gives the most
 * actionable message. An order that passes everything above the approval
 * threshold is still `ok`, just flagged for a human.
 */
export function evaluateGuardrails(args: {
  guardrails: Guardrails;
  notionalUsd: string;
  spentTodayUsd: string;
}): GuardrailDecision {
  const notional = dec(args.notionalUsd);
  if (!notional.isFinite() || notional.lte(0)) {
    return {
      ok: false,
      code: "INVALID_NOTIONAL",
      message: "Order notional must be greater than zero.",
    };
  }

  const { guardrails } = args;
  if (!guardrails.liveEnabled) {
    return {
      ok: false,
      code: "LIVE_DISABLED",
      message: "Live trading is off. Enable it in guardrails before placing a live order.",
    };
  }

  if (notional.gt(dec(guardrails.maxTradeUsd))) {
    return {
      ok: false,
      code: "MAX_TRADE_EXCEEDED",
      message: `Order of $${args.notionalUsd} exceeds the per-trade limit of $${guardrails.maxTradeUsd}.`,
    };
  }

  if (notional.gt(dec(HARD_MAX_LIVE_USD))) {
    return {
      ok: false,
      code: "HARD_CAP_EXCEEDED",
      message: `Order exceeds the platform hard cap of $${HARD_MAX_LIVE_USD}.`,
    };
  }

  const afterThisOrder = dec(args.spentTodayUsd).add(notional);
  if (afterThisOrder.gt(dec(guardrails.dailyCapUsd))) {
    return {
      ok: false,
      code: "DAILY_CAP_EXCEEDED",
      message:
        `This order would take today's spend to ${usd(afterThisOrder)}, ` +
        `above the daily cap of $${guardrails.dailyCapUsd}.`,
    };
  }

  return { ok: true, requiresApproval: notional.gt(dec(guardrails.approvalAboveUsd)) };
}
