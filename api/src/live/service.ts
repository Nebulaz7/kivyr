/**
 * The live order pipeline: guardrail, record, quote, sign, execute.
 *
 * This is the real-money mirror of `paper/execute.ts` and it is kept entirely
 * separate on purpose. Paper and live share no table and no write path; the only
 * thing they share is `@kivyr/engine` for number formatting and `findLiveAsset`
 * for symbol resolution.
 *
 * The shape of a request is deliberately the same at every stage, so a caller
 * always gets back the current state of one row:
 *
 *   1. Idempotency — a retried key returns the existing order, never a new trade.
 *   2. Resolve the asset — only a `live_supported` defi listing can go to Gateway.
 *   3. Guardrails — reject, hold for approval, or proceed.
 *   4. Place the quote, sign the payloads, then execute only if explicitly enabled.
 *
 * Signing happens whether or not execution is enabled. That keeps the demo
 * honest: the real signature encodings run on every live request, but no money
 * moves unless an operator sets `KIVYR_LIVE_EXECUTE=1`.
 */
import { randomUUID } from "node:crypto";
import { dec, qty as roundQty, usd } from "@kivyr/engine";
import { DbError, insert, select, update } from "../db/client.ts";
import {
  GatewayError,
  createStamper,
  createUser,
  executeOrder,
  findWallet,
  listBalances,
  loadOrCreateSigner,
  placeOrder,
  waitForFinalOrder,
  withOrgSession,
  type Balance,
  type GatewayUser,
  type OrgSession,
} from "../gateway/index.ts";
import { findLiveAsset } from "../paper/store.ts";
import { getPrice } from "../prices/service.ts";
import {
  HARD_MAX_LIVE_USD,
  evaluateGuardrails,
  getGuardrails,
  spentTodayUsd,
  type Guardrails,
} from "./guardrails.ts";

/** A user-facing live-trading refusal, distinct from a bug. Carries a `code`. */
export class LiveError extends Error {
  readonly code: string;
  readonly detail: Record<string, unknown>;

  constructor(code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message);
    this.name = "LiveError";
    this.code = code;
    this.detail = detail;
  }

  toJSON(): { code: string; message: string } & Record<string, unknown> {
    return { code: this.code, message: this.message, ...this.detail };
  }
}

// ---------------------------------------------------------------------------
// DB rows

export interface LiveOrderError {
  code?: string;
  message?: string;
  [key: string]: unknown;
}

export interface LiveOrderView {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  notionalUsd: string | null;
  qty: string;
  status: string;
  approvalStatus: string;
  gatewayOrderId: string | null;
  error: LiveOrderError | null;
  createdAt: string;
  updatedAt: string;
}

interface LiveOrderRecord extends LiveOrderView {
  userId: string;
  agentTokenId: string | null;
  idempotencyKey: string;
  assetId: string;
}

const RECORD_COLUMNS =
  "id,user_id,agent_token_id,idempotency_key,gateway_order_id,asset_id,symbol,side," +
  "qty::text,notional_usd::text,status,approval_status,error,created_at,updated_at";

interface LiveOrderDbRow {
  id: string;
  user_id: string;
  agent_token_id: string | null;
  idempotency_key: string;
  gateway_order_id: string | null;
  asset_id: string;
  symbol: string;
  side: "buy" | "sell";
  qty: string;
  notional_usd: string | null;
  status: string;
  approval_status: string;
  error: unknown;
  created_at: string;
  updated_at: string;
}

function toRecord(row: LiveOrderDbRow): LiveOrderRecord {
  return {
    id: row.id,
    userId: row.user_id,
    agentTokenId: row.agent_token_id,
    idempotencyKey: row.idempotency_key,
    gatewayOrderId: row.gateway_order_id,
    assetId: row.asset_id,
    symbol: row.symbol,
    side: row.side,
    qty: row.qty,
    notionalUsd: row.notional_usd,
    status: row.status,
    approvalStatus: row.approval_status,
    error: narrowError(row.error),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The public shape: what crosses to the dashboard and the MCP client. */
export function toView(record: LiveOrderRecord): LiveOrderView {
  return {
    id: record.id,
    symbol: record.symbol,
    side: record.side,
    notionalUsd: record.notionalUsd,
    qty: record.qty,
    status: record.status,
    approvalStatus: record.approvalStatus,
    gatewayOrderId: record.gatewayOrderId,
    error: record.error,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function narrowError(value: unknown): LiveOrderError | null {
  if (typeof value !== "object" || value === null) return null;
  return value as LiveOrderError;
}

// ---------------------------------------------------------------------------
// Reads

export async function listLiveOrders(userId: string, limit = 20): Promise<LiveOrderView[]> {
  const rows = await select<LiveOrderDbRow>("live_orders", {
    select: RECORD_COLUMNS,
    filters: { user_id: `eq.${userId}` },
    query: { order: "created_at.desc" },
    limit,
  });
  return rows.map((row) => toView(toRecord(row)));
}

async function getLiveOrderRecordById(orderId: string): Promise<LiveOrderRecord | null> {
  const rows = await select<LiveOrderDbRow>("live_orders", {
    select: RECORD_COLUMNS,
    filters: { id: `eq.${orderId}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toRecord(row) : null;
}

async function getLiveOrderRecordByIdempotencyKey(
  userId: string,
  idempotencyKey: string,
): Promise<LiveOrderRecord | null> {
  const rows = await select<LiveOrderDbRow>("live_orders", {
    select: RECORD_COLUMNS,
    filters: { user_id: `eq.${userId}`, idempotency_key: `eq.${idempotencyKey}` },
    limit: 1,
  });
  const row = rows[0];
  return row ? toRecord(row) : null;
}

export async function getLiveOrderStatus(userId: string, orderId: string): Promise<LiveOrderView> {
  const record = await getLiveOrderRecordById(orderId);
  if (!record || record.userId !== userId) {
    throw new LiveError("ORDER_NOT_FOUND", "No live order with that id.");
  }
  return toView(record);
}

// ---------------------------------------------------------------------------
// Gateway provisioning and funding status

export interface LiveGatewayView {
  userId: string;
  solanaAddress: string | null;
  usdcBalance: string;
  chain: string;
}

export interface LiveStatus {
  guardrails: Guardrails | null;
  spend: { todayUsd: string; dailyCapUsd: string; hardMaxUsd: string };
  orders: LiveOrderView[];
  executeEnabled: boolean;
  gateway: LiveGatewayView | null;
  error: string | null;
}

export function liveExecuteEnabled(): boolean {
  return process.env.KIVYR_LIVE_EXECUTE === "1";
}

/**
 * Creates (or returns) the Gateway user for this Supabase user.
 *
 * `external_ref_id` is the Supabase user id, so the call is idempotent: the same
 * person always maps to the same Gateway user and wallet. The returned id is
 * persisted for observability, but every call still goes through `createUser`
 * because that is the honest source of truth and it is cheap.
 */
async function ensureGatewayUser(userId: string, session: OrgSession): Promise<GatewayUser> {
  const { signer } = loadOrCreateSigner();
  const user = await createUser({
    organizationId: session.organizationId,
    externalRefId: userId,
    signerPublicKey: signer.publicKeyHex,
    token: session.token,
  });

  await persistGatewayUserId(userId, user.user_id).catch(() => undefined);
  return user;
}

async function persistGatewayUserId(userId: string, gatewayUserId: string): Promise<void> {
  const rows = await select<{ gateway_user_id: string | null }>("profiles", {
    select: "gateway_user_id",
    filters: { id: `eq.${userId}` },
    limit: 1,
  });
  if (rows[0]?.gateway_user_id === gatewayUserId) return;
  await update("profiles", { id: `eq.${userId}` }, { gateway_user_id: gatewayUserId });
}

/** Keeps a Gateway balance as the decimal string the API returned, never a float. */
function usdcAvailable(balances: Balance[], chain = "solana"): string {
  const match = balances.find(
    (b) => b.symbol?.toUpperCase() === "USDC" && (!chain || b.chain === chain),
  );
  return match?.available ?? "0";
}

async function getGatewayWallet(userId: string): Promise<LiveGatewayView> {
  return withOrgSession(async (session) => {
    const user = await ensureGatewayUser(userId, session);
    const balances = await listBalances(user.user_id, session.token).catch(() => [] as Balance[]);
    const wallet = findWallet(user, "solana");
    return {
      userId: user.user_id,
      solanaAddress: wallet?.address ?? null,
      usdcBalance: usdcAvailable(balances, "solana"),
      chain: "solana",
    };
  });
}

/**
 * Everything the live page needs in one call. A Gateway failure is reported in
 * `error` rather than thrown, so the page still renders guardrails and history
 * when the exchange is unreachable.
 */
export async function getLiveStatus(userId: string): Promise<LiveStatus> {
  const [guardrails, todayUsd, orders] = await Promise.all([
    getGuardrails(userId),
    spentTodayUsd(userId),
    listLiveOrders(userId, 20),
  ]);

  let gateway: LiveGatewayView | null = null;
  let error: string | null = null;
  try {
    gateway = await getGatewayWallet(userId);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return {
    guardrails,
    spend: {
      todayUsd,
      dailyCapUsd: guardrails?.dailyCapUsd ?? "0",
      hardMaxUsd: HARD_MAX_LIVE_USD,
    },
    orders,
    executeEnabled: liveExecuteEnabled(),
    gateway,
    error,
  };
}

// ---------------------------------------------------------------------------
// Writes

export interface LiveOrderInput {
  userId: string;
  agentTokenId: string | null;
  symbol: string;
  side: "buy" | "sell";
  /** USD to spend (buy) or receive (sell). Guardrails apply to this number. */
  notionalUsd: string;
  idempotencyKey?: string;
}

export async function requestLiveOrder(input: LiveOrderInput): Promise<LiveOrderView> {
  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();

  // 1. A retried request must resolve to the same trade, not a second one.
  const existing = await getLiveOrderRecordByIdempotencyKey(input.userId, idempotencyKey);
  if (existing) return toView(existing);

  // 2. Only a live-tradeable defi spot listing can reach Gateway. Live perp
  //    orders need a leverage field Gateway expects and we do not send yet, so
  //    restricting to spot turns a would-be "invalid leverage" into an honest
  //    refusal.
  const asset = await findLiveAsset(input.symbol, { type: "spot" });
  if (!asset) {
    throw new LiveError(
      "ASSET_NOT_LIVE",
      `${input.symbol} cannot be traded live. Live orders currently support ` +
        "live-tradeable spot assets only.",
      { symbol: input.symbol },
    );
  }

  // 3. Validate the notional before writing anything.
  const notional = dec(input.notionalUsd);
  if (!notional.isFinite() || notional.lte(0)) {
    throw new LiveError("INVALID_NOTIONAL", "notional_usd must be greater than zero.");
  }
  const notionalUsd = usd(notional);

  // 4. Guardrails decide: refuse, hold, or proceed.
  const guardrails = await getGuardrails(input.userId);
  if (!guardrails) {
    throw new LiveError("GUARDRAILS_MISSING", "No guardrails are configured for this user.");
  }
  const spent = await spentTodayUsd(input.userId);
  const decision = evaluateGuardrails({ guardrails, notionalUsd, spentTodayUsd: spent });

  // 5. Estimate the base-unit quantity from the current price for the record.
  const price = await getPrice(asset.symbol, asset.type === "perp" ? "perp" : "spot");
  const priceValue = dec(price.price);
  if (!priceValue.gt(0)) {
    throw new LiveError("PRICE_UNAVAILABLE", `No usable price for ${asset.symbol}.`);
  }
  const estimatedQty = roundQty(notional.div(priceValue));

  const base = {
    userId: input.userId,
    agentTokenId: input.agentTokenId,
    idempotencyKey,
    assetId: asset.id,
    symbol: asset.symbol,
    side: input.side,
    qty: estimatedQty,
    notionalUsd,
  };

  if (!decision.ok) {
    // Record the refusal so the user sees why in the dashboard. No Gateway call.
    return insertLiveOrderRow({
      ...base,
      status: "rejected",
      approvalStatus: "not_required",
      error: { code: decision.code, message: decision.message },
    });
  }

  if (decision.requiresApproval) {
    return insertLiveOrderRow({
      ...base,
      status: "pending_approval",
      approvalStatus: "pending",
    });
  }

  const inserted = await insertLiveOrderRow({
    ...base,
    status: "submitted",
    approvalStatus: "not_required",
  });
  return executeLiveOrder(inserted.id);
}

interface InsertLiveOrderValues {
  userId: string;
  agentTokenId: string | null;
  idempotencyKey: string;
  assetId: string;
  symbol: string;
  side: "buy" | "sell";
  qty: string;
  notionalUsd: string;
  status: string;
  approvalStatus: string;
  error?: unknown;
}

async function insertLiveOrderRow(values: InsertLiveOrderValues): Promise<LiveOrderView> {
  try {
    const rows = await insert<LiveOrderDbRow>("live_orders", {
      user_id: values.userId,
      agent_token_id: values.agentTokenId,
      idempotency_key: values.idempotencyKey,
      asset_id: values.assetId,
      symbol: values.symbol,
      side: values.side,
      qty: values.qty,
      notional_usd: values.notionalUsd,
      status: values.status,
      approval_status: values.approvalStatus,
      error: values.error ?? null,
    });
    return toView(toRecord(rows[0]!));
  } catch (error) {
    // A concurrent retry lost the race on the unique key; return that winner.
    if (error instanceof DbError && error.code === "23505") {
      const existing = await getLiveOrderRecordByIdempotencyKey(
        values.userId,
        values.idempotencyKey,
      );
      if (existing) return toView(existing);
    }
    throw error;
  }
}

async function updateLiveOrder(orderId: string, patch: Record<string, unknown>): Promise<void> {
  await update("live_orders", { id: `eq.${orderId}` }, patch);
}

/** Maps a Gateway order status onto our `live_orders.status` vocabulary. */
function mapGatewayStatus(status: string | undefined): string {
  switch (status) {
    case "complete":
      return "filled";
    case "canceled":
      return "canceled";
    case "failed":
      return "failed";
    default:
      return "submitted";
  }
}

/**
 * Quotes, signs, and (if enabled) executes one recorded order.
 *
 * Only ever called for a row that is already `submitted`, so a rejection or a
 * pending approval can never reach Gateway. Every failure updates the row rather
 * than throwing, which keeps the dashboard's view of an order truthful.
 */
async function executeLiveOrder(orderId: string): Promise<LiveOrderView> {
  const record = await getLiveOrderRecordById(orderId);
  if (!record) throw new LiveError("ORDER_NOT_FOUND", "No live order with that id.");

  const notional = record.notionalUsd ?? "0";

  try {
    // Quote: `qty_unit: "quote"` makes `notional` the USD amount, independent of
    // the asset's price. The response carries the payloads we must sign.
    const quoted = await withOrgSession(async (session) => {
      const gatewayUser = await ensureGatewayUser(record.userId, session);
      const placed = await placeOrder({
        userId: gatewayUser.user_id,
        token: session.token,
        assetId: record.assetId,
        qty: notional,
        side: record.side,
        type: "market",
        qtyUnit: "quote",
      });
      return { placed, gatewayUserId: gatewayUser.user_id };
    });

    if (!quoted.placed.order_id) {
      // Gateway reports why it refused the quote ("Insufficient balance", etc.)
      // in `quote.issues`; surface it so the dashboard is actionable.
      const issues = quoted.placed.quote?.issues;
      const issueText = Array.isArray(issues)
        ? issues.map((issue) => String(issue)).join("; ")
        : issues
          ? String(issues)
          : "";
      await updateLiveOrder(orderId, {
        status: "failed",
        error: {
          code: "QUOTE_REJECTED",
          message: issueText
            ? `True Markets rejected the quote: ${issueText}`
            : "True Markets did not create an order for this quote.",
          issues: issues ?? null,
        },
      });
      return (await requireRecord(orderId));
    }

    const gatewayOrderId = quoted.placed.order_id;
    const payloads = quoted.placed.payloads ?? [];

    // Real signing, every time. This is the part that must be correct.
    const { signer } = loadOrCreateSigner();
    const stamp = createStamper(signer);
    const signatures = payloads.map((payload) => stamp(payload.payload));

    if (!liveExecuteEnabled()) {
      await updateLiveOrder(orderId, {
        gateway_order_id: gatewayOrderId,
        status: "failed",
        error: {
          code: "LIVE_EXECUTE_DISABLED",
          message:
            "Quoted and signed, but execution is disabled on this deployment " +
            "(KIVYR_LIVE_EXECUTE is not 1). No money moved.",
        },
      });
      return requireRecord(orderId);
    }

    const state = await withOrgSession(async (session) => {
      await executeOrder({
        userId: quoted.gatewayUserId,
        token: session.token,
        orderId: gatewayOrderId,
        signatures,
      });
      return waitForFinalOrder(
        { userId: quoted.gatewayUserId, token: session.token, orderId: gatewayOrderId },
        { timeoutMs: 30_000, intervalMs: 1_500 },
      );
    });

    await updateLiveOrder(orderId, {
      gateway_order_id: gatewayOrderId,
      status: mapGatewayStatus(state.status),
      error: null,
    });
  } catch (error) {
    const detail =
      error instanceof GatewayError
        ? { code: error.type ?? "GATEWAY_ERROR", message: error.message, status: error.status }
        : {
            code: "LIVE_ORDER_FAILED",
            message: error instanceof Error ? error.message : String(error),
          };
    await updateLiveOrder(orderId, { status: "failed", error: detail });
  }

  return requireRecord(orderId);
}

async function requireRecord(orderId: string): Promise<LiveOrderView> {
  const record = await getLiveOrderRecordById(orderId);
  if (!record) throw new LiveError("ORDER_NOT_FOUND", "No live order with that id.");
  return toView(record);
}

/** Approves a held order and immediately runs it through the pipeline. */
export async function approveLiveOrder(userId: string, orderId: string): Promise<LiveOrderView> {
  const record = await getLiveOrderRecordById(orderId);
  if (!record || record.userId !== userId) {
    throw new LiveError("ORDER_NOT_FOUND", "No live order with that id.");
  }
  if (record.status !== "pending_approval" || record.approvalStatus !== "pending") {
    throw new LiveError("NOT_PENDING_APPROVAL", "That order is not waiting for approval.");
  }

  await updateLiveOrder(orderId, {
    status: "submitted",
    approval_status: "approved",
    error: null,
  });
  return executeLiveOrder(orderId);
}

/** Rejects a held order. It never reaches Gateway. */
export async function rejectLiveOrder(userId: string, orderId: string): Promise<LiveOrderView> {
  const record = await getLiveOrderRecordById(orderId);
  if (!record || record.userId !== userId) {
    throw new LiveError("ORDER_NOT_FOUND", "No live order with that id.");
  }
  if (record.status !== "pending_approval") {
    throw new LiveError("NOT_PENDING_APPROVAL", "That order is not waiting for approval.");
  }

  await updateLiveOrder(orderId, {
    status: "rejected",
    approval_status: "rejected",
    error: { code: "APPROVAL_REJECTED", message: "Rejected by the user in the dashboard." },
  });
  return requireRecord(orderId);
}
