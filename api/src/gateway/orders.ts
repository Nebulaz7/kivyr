import { request, sleep } from "./client.ts";

export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit";
export type QtyUnit = "quote" | "base";

export interface Payload {
  /** Unsigned wallet transaction. Sign this string byte-for-byte. */
  payload: string;
  [key: string]: unknown;
}

export interface PlacedOrder {
  order_id?: string;
  quote?: { issues?: unknown; [key: string]: unknown };
  payloads?: Payload[];
  [key: string]: unknown;
}

export type OrderStatus = "complete" | "pending" | "canceled" | "failed" | string;

export interface OrderState {
  status?: OrderStatus;
  executed_qty?: string;
  [key: string]: unknown;
}

/**
 * Places an order for a user. Returns the quote plus the unsigned payloads,
 * which must be signed and executed within about two minutes or the quote
 * goes stale.
 *
 * `qty_unit: "quote"` means qty is spent in the quote currency (USDC), which
 * is what makes a "$2 trade" expressible regardless of the asset's price.
 */
export async function placeOrder(args: {
  userId: string;
  token: string;
  assetId: string;
  qty: string;
  side: OrderSide;
  type: OrderType;
  qtyUnit?: QtyUnit;
  limitPrice?: string;
}): Promise<PlacedOrder> {
  return request<PlacedOrder>("POST", "/v1/gateway/orders", {
    token: args.token,
    onBehalfOf: args.userId,
    body: {
      asset_id: args.assetId,
      qty: args.qty,
      qty_unit: args.qtyUnit ?? "quote",
      side: args.side,
      type: args.type,
      ...(args.limitPrice === undefined ? {} : { limit_price: args.limitPrice }),
    },
  });
}

export async function executeOrder(args: {
  userId: string;
  token: string;
  orderId: string;
  signatures: string[];
}): Promise<OrderState> {
  return request<OrderState>("POST", `/v1/gateway/orders/${args.orderId}/execute`, {
    token: args.token,
    onBehalfOf: args.userId,
    body: { signatures: args.signatures, auth_type: "api_key" },
  });
}

export async function getOrder(args: {
  userId: string;
  token: string;
  orderId: string;
}): Promise<OrderState> {
  return request<OrderState>("GET", `/v1/gateway/orders/${args.orderId}`, {
    token: args.token,
    onBehalfOf: args.userId,
  });
}

/** Polls until the order reaches a final state. */
export async function waitForFinalOrder(
  args: { userId: string; token: string; orderId: string },
  { timeoutMs = 90_000, intervalMs = 2000 } = {},
): Promise<OrderState> {
  const final = new Set(["complete", "canceled", "failed"]);
  const deadline = Date.now() + timeoutMs;
  let state: OrderState = {};

  while (Date.now() < deadline) {
    state = await getOrder(args);
    if (state.status && final.has(state.status)) return state;
    await sleep(intervalMs);
  }
  return state;
}

export interface OrgTransaction {
  id: string;
  status?: string;
  [key: string]: unknown;
}

/**
 * Your organization's transactions cover every user, so this call is made
 * without `TM-On-Behalf-Of`.
 */
export async function listOrgTransactions(args: {
  organizationId: string;
  token: string;
  type?: "order" | "transfer";
}): Promise<OrgTransaction[]> {
  const response = await request<{ data: OrgTransaction[] }>(
    "GET",
    `/v1/gateway/organizations/${args.organizationId}/transactions`,
    { token: args.token, query: args.type ? { type: args.type } : undefined },
  );
  return response.data ?? [];
}
