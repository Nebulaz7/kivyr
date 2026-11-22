/**
 * The Kivyr MCP server.
 *
 * One server instance per HTTP request, because the transport is stateless and
 * the identity arrives with the bearer token. Building the tool table per request
 * costs microseconds and removes a whole class of cross-user session bugs.
 *
 * Two rules govern everything here:
 *   - No tool writes slippage, fees, or guardrails. An agent may trade inside the
 *     user's settings; it may never change them.
 *   - Errors are structured JSON with a stable `code`, because an agent branches
 *     on codes, not on prose.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { AgentIdentity } from "../../auth/agents.ts";
import { getPrice } from "../../prices/service.ts";
import { getSkillBySlug, listSkills } from "../../skills/store.ts";
import { PaperError, cancelPaperOrder, placePaperOrder, sweepPendingOrders } from "../../paper/execute.ts";
import { getLiveOrderStatus, requestLiveOrder } from "../../live/service.ts";
import {
  endPaperSession,
  getEquityHistory,
  getPortfolio,
  getSessionReport,
  startPaperSession,
} from "../../paper/portfolio.ts";
import { findAsset, getAccountByUser, listAssets, listPendingOrders } from "../../paper/store.ts";

export const SERVER_NAME = "kivyr";
export const SERVER_VERSION = "0.1.0";

/** Handle one stateless MCP request for an authenticated agent. */
export async function handleMcpRequest(
  request: Request,
  identity: AgentIdentity,
): Promise<Response> {
  const server = buildServer(identity);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

function buildServer(identity: AgentIdentity): Server {
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "Kivyr is a paper-trading account priced from real True Markets market data. " +
        "Start with list_assets and get_price, open a session with start_session, " +
        "then trade with place_paper_order. Read performance with get_portfolio and " +
        "get_session_report. All money is a decimal string.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const name = request.params.name;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;

    try {
      const result = await dispatch(name, args, identity);
      return text(result, false);
    } catch (error) {
      return text(errorPayload(error), true);
    }
  });

  return server;
}

// ---------------------------------------------------------------------------
// Dispatch

async function dispatch(
  name: string,
  args: Record<string, unknown>,
  identity: AgentIdentity,
): Promise<unknown> {
  switch (name) {
    // --- Read -------------------------------------------------------------
    case "list_assets":
      return listAssets({
        kind: optionalEnum(args, "kind", ["spot", "perp"]),
        query: optionalString(args, "query"),
        liveOnly: optionalBoolean(args, "live_only") ?? false,
        betaOnly: optionalBoolean(args, "beta_only") ?? false,
        limit: optionalNumber(args, "limit") ?? 50,
      });

    case "get_price": {
      const symbol = requireString(args, "symbol");
      const assetType = optionalEnum(args, "asset_type", ["spot", "perp"]);
      const asset = await findAsset(symbol, assetType ? { type: assetType } : {});
      if (!asset) throw new PaperError("UNKNOWN_SYMBOL", `No asset named ${symbol}.`, { symbol });

      const quote = await getPrice(asset.symbol, asset.type === "perp" ? "perp" : "spot");
      const account = await getAccountByUser(identity.userId);

      return {
        assetId: asset.id,
        symbol: asset.symbol,
        type: asset.type,
        venue: asset.venue,
        price: quote.price,
        interval: quote.interval,
        assetClass: quote.assetClass,
        slippageBps: account?.slippageBps ?? null,
        feeBps: account?.feeBps ?? null,
      };
    }

    case "get_portfolio":
      return getPortfolio(identity.userId);

    case "get_open_orders": {
      const account = await getAccountByUser(identity.userId);
      if (!account) throw new PaperError("ACCOUNT_NOT_FOUND", "This user has no paper account.");

      // Evaluate resting orders first, so what comes back is what is still open.
      await sweepPendingOrders(account.id).catch(() => undefined);

      const orders = await listPendingOrders(account.id);
      const symbol = optionalString(args, "symbol");
      const filtered = symbol
        ? orders.filter((o) => o.symbol.toUpperCase() === symbol.toUpperCase())
        : orders;

      return { count: filtered.length, orders: filtered };
    }

    case "get_equity_history":
      return getEquityHistory(identity.userId, {
        sessionId: optionalString(args, "session_id") ?? null,
        limit: optionalNumber(args, "limit"),
      });

    case "get_session_report":
      return getSessionReport(identity.userId, requireString(args, "session_id"));

    case "list_skills":
      return listSkills();

    case "get_skill": {
      const slug = requireString(args, "slug");
      const skill = await getSkillBySlug(slug);
      if (!skill) throw new PaperError("UNKNOWN_SKILL", `No skill with slug ${slug}.`, { slug });
      return skill;
    }

    // --- Paper ------------------------------------------------------------
    case "start_session":
      return startPaperSession({
        userId: identity.userId,
        durationMinutes: requireNumber(args, "duration_minutes"),
        skillSlug: optionalString(args, "skill_slug") ?? null,
        agentTokenId: identity.tokenId,
      });

    case "end_session":
      return endPaperSession(identity.userId, requireString(args, "session_id"));

    case "place_paper_order":
      return placePaperOrder({
        userId: identity.userId,
        symbol: requireString(args, "symbol"),
        side: requireEnum(args, "side", ["buy", "sell"]),
        type: requireEnum(args, "type", ["market", "limit", "stop"]),
        qty: requireDecimal(args, "qty"),
        limitPrice: optionalDecimal(args, "limit_price"),
        stopPrice: optionalDecimal(args, "stop_price"),
        idempotencyKey: optionalString(args, "idempotency_key"),
        sessionId: optionalString(args, "session_id") ?? null,
        assetType: optionalEnum(args, "asset_type", ["spot", "perp"]),
      });

    case "cancel_paper_order":
      return cancelPaperOrder(identity.userId, requireString(args, "order_id"));

    // --- Live (Day 5) -----------------------------------------------------
    case "request_live_order":
      return requestLiveOrder({
        userId: identity.userId,
        agentTokenId: identity.tokenId,
        symbol: requireString(args, "symbol"),
        side: requireEnum(args, "side", ["buy", "sell"]),
        notionalUsd: requireDecimal(args, "notional_usd"),
        idempotencyKey: optionalString(args, "idempotency_key"),
      });

    case "get_live_order_status":
      return getLiveOrderStatus(identity.userId, requireString(args, "order_id"));

    default:
      throw new PaperError("UNKNOWN_TOOL", `No tool named ${name}.`, { tool: name });
  }
}

// ---------------------------------------------------------------------------
// Tool table

const TOOLS: Tool[] = [
  {
    name: "list_assets",
    description:
      "Search the tradeable asset catalog. Returns symbol, name, type (spot or perp), " +
      "live_supported (True Markets can trade it) and beta (perp or memecoin, advisory).",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["spot", "perp"], description: "Filter by instrument type." },
        query: { type: "string", description: "Substring of a symbol or name, e.g. SOL." },
        live_only: { type: "boolean", description: "Only assets True Markets can actually trade." },
        beta_only: { type: "boolean", description: "Only perps and memecoins." },
        limit: { type: "number", description: "Max rows, default 50." },
      },
    },
  },
  {
    name: "get_price",
    description:
      "Current price for a symbol from True Markets market data, plus this account's " +
      "slippage and fee settings in basis points.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "e.g. SOL, BTC." },
        asset_type: { type: "string", enum: ["spot", "perp"], description: "Disambiguate spot vs perp." },
      },
      required: ["symbol"],
    },
  },
  {
    name: "get_portfolio",
    description:
      "Cash, open positions marked to market, equity, unrealized and realized P&L. " +
      "Also evaluates any resting limit or stop orders.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_open_orders",
    description: "Paper orders still waiting to trigger. Evaluates them before returning.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Only orders for this symbol." },
      },
    },
  },
  {
    name: "get_equity_history",
    description: "Equity snapshots over time, oldest first, optionally for one session.",
    inputSchema: {
      type: "object",
      properties: {
        session_id: { type: "string", description: "Restrict to one session." },
        limit: { type: "number", description: "Max points, most recent kept." },
      },
    },
  },
  {
    name: "get_session_report",
    description:
      "Performance report for a session: return, max drawdown, trades, wins, losses, " +
      "win rate and fees.",
    inputSchema: {
      type: "object",
      properties: { session_id: { type: "string" } },
      required: ["session_id"],
    },
  },
  {
    name: "list_skills",
    description: "The curated trading skills registry, credited to their original authors.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_skill",
    description: "One skill by slug, including its install payload.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string" } },
      required: ["slug"],
    },
  },
  {
    name: "start_session",
    description:
      "Open a timed paper-trading session. Starting equity is recorded now so the " +
      "session's return is measured from here, not from the account's opening balance.",
    inputSchema: {
      type: "object",
      properties: {
        duration_minutes: { type: "number", description: "Length of the session." },
        skill_slug: { type: "string", description: "Optional skill this session follows." },
      },
      required: ["duration_minutes"],
    },
  },
  {
    name: "end_session",
    description: "Close a session and write its final report.",
    inputSchema: {
      type: "object",
      properties: { session_id: { type: "string" } },
      required: ["session_id"],
    },
  },
  {
    name: "place_paper_order",
    description:
      "Place a paper order against real market prices with fake money. A market order " +
      "fills immediately; a limit or stop order rests until triggered. Quantity and " +
      "prices are decimal strings, e.g. \"1.5\". Pass an idempotency_key to make retries safe.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "e.g. SOL." },
        side: { type: "string", enum: ["buy", "sell"] },
        type: { type: "string", enum: ["market", "limit", "stop"] },
        qty: { type: "string", description: "Positive decimal string, e.g. \"2.5\"." },
        limit_price: { type: "string", description: "Required when type is limit." },
        stop_price: { type: "string", description: "Required when type is stop." },
        idempotency_key: { type: "string", description: "Reuse across retries of one intent." },
        session_id: { type: "string", description: "Attribute the fill to an active session." },
        asset_type: { type: "string", enum: ["spot", "perp"], description: "Disambiguate spot vs perp." },
      },
      required: ["symbol", "side", "type", "qty"],
    },
  },
  {
    name: "cancel_paper_order",
    description: "Cancel a paper order that has not filled yet.",
    inputSchema: {
      type: "object",
      properties: { order_id: { type: "string" } },
      required: ["order_id"],
    },
  },
  {
    name: "request_live_order",
    description:
      "Request a real-money order through True Markets Gateway, subject to the user's " +
      "guardrails. notional_usd is the USD amount to spend (buy) or receive (sell). " +
      "Orders above the approval threshold come back as pending_approval and wait for a " +
      "human tap in the dashboard; orders breaching a limit come back rejected. On a " +
      "deployment without execution enabled the order is quoted and signed but not sent. " +
      "Pass an idempotency_key so a retry resolves to the same trade.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "e.g. SOL. Must be live-tradeable." },
        side: { type: "string", enum: ["buy", "sell"] },
        notional_usd: { type: "string", description: "USD amount as a decimal string, e.g. \"2\"." },
        idempotency_key: { type: "string", description: "Reuse across retries of one intent." },
      },
      required: ["symbol", "side", "notional_usd"],
    },
  },
  {
    name: "get_live_order_status",
    description: "Current status of a live order by its id.",
    inputSchema: {
      type: "object",
      properties: { order_id: { type: "string" } },
      required: ["order_id"],
    },
  },
];

// ---------------------------------------------------------------------------
// Result and argument helpers

function text(payload: unknown, isError: boolean): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

function errorPayload(error: unknown): { code: string; message: string } & Record<string, unknown> {
  if (error instanceof PaperError) return error.toJSON() as { code: string; message: string };
  if (error && typeof error === "object" && "code" in error && "message" in error) {
    const e = error as { code: unknown; message: unknown };
    return { code: String(e.code), message: String(e.message) };
  }
  return {
    code: "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error),
  };
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  throw new PaperError("INVALID_ARGUMENT", `Missing or invalid argument: ${key}.`, { argument: key });
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function requireNumber(args: Record<string, unknown>, key: string): number {
  const value = args[key];
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) {
    throw new PaperError("INVALID_ARGUMENT", `Missing or invalid number: ${key}.`, { argument: key });
  }
  return n;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

/** Decimal fields accept a string (preferred) or a number, and leave as a string. */
function requireDecimal(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  throw new PaperError("INVALID_ARGUMENT", `Missing or invalid decimal: ${key}.`, { argument: key });
}

function optionalDecimal(args: Record<string, unknown>, key: string): string | null {
  const value = args[key];
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function requireEnum<T extends string>(
  args: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T {
  const value = args[key];
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  throw new PaperError(
    "INVALID_ARGUMENT",
    `Argument ${key} must be one of: ${allowed.join(", ")}.`,
    { argument: key },
  );
}

function optionalEnum<T extends string>(
  args: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = args[key];
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  return undefined;
}
