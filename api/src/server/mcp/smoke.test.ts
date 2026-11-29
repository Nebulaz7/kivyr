/**
 * The MCP smoke test.
 *
 * Two layers, deliberately:
 *
 *   1. A hermetic contract check of the HTTP surface — health and the auth
 *      boundary on `/mcp`. It needs no database, no network and no secrets, so it
 *      runs on every `pnpm test` and catches the day someone loosens the token
 *      check or drops the CORS preflight.
 *
 *   2. A full paper-trading loop through the MCP tools. This one needs an agent
 *      token and DB access, so it is opt-in: set `KIVYR_SMOKE_TOKEN` and it
 *      executes. By default it drives the app in process via
 *      `createApp().request()` (no socket); set `KIVYR_SMOKE_MCP_URL` to hit a
 *      running server instead. Unset, it skips with a reason rather than
 *      failing a machine that has no credentials.
 *
 * Uses plain JSON-RPC `<tools/call>` rather than the MCP SDK transport: the
 * server is stateless and answers a bare `tools/call`, and the SDK transport
 * resets on Node 24 against this endpoint. Fewer moving parts for a test is a
 * feature.
 *
 * The loop spends *paper* money (fake USD). It never calls execution-enabled
 * live trading; the only live request it makes is a zero-notional one, which the
 * guardrail rejects before Gateway is ever contacted.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.ts";

// ---------------------------------------------------------------------------
// 1. Hermetic HTTP contract (no DB, no network)

test("GET /health is ok", async () => {
  const res = await createApp().request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: true,
    service: "kivyr-api",
    version: "0.1.0",
  });
});

test("POST /mcp without a bearer token is 401 UNAUTHORIZED", async () => {
  const res = await createApp().request("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { code?: string }).code, "UNAUTHORIZED");
});

test("POST /mcp with a non-kivyr token is 401", async () => {
  const res = await createApp().request("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer not-a-kivyr-token" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { code?: string }).code, "UNAUTHORIZED");
});

test("CORS preflight on /mcp is allowed from the web app origin", async () => {
  const res = await createApp().request("/mcp", {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:3000",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.ok(res.status < 300, `expected a 2xx preflight, got ${res.status}`);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

// ---------------------------------------------------------------------------
// 2. Full paper loop (opt-in; needs a running API and an agent token)

const MCP_URL = process.env.KIVYR_SMOKE_MCP_URL?.trim();
const TOKEN = process.env.KIVYR_SMOKE_TOKEN?.trim();
const SYMBOL = process.env.KIVYR_SMOKE_SYMBOL?.trim() || "SOL";
const QTY = process.env.KIVYR_SMOKE_QTY?.trim() || "0.01";

// With a URL we hit a running server; without one we drive the same app in
// process, which needs no socket but does need the API's DB credentials (it
// loads api/.env itself). Either way the code path under test is identical.
const skipReason = TOKEN
  ? false
  : "set KIVYR_SMOKE_TOKEN (and optionally KIVYR_SMOKE_MCP_URL) to run the live MCP loop";

test("MCP paper loop: session, fill, flatten, report", { skip: skipReason }, async (t) => {
  let nextId = 1;
  // Reuse one key per intent so a retry resolves to the same order.
  const run = `smoke-${Date.now()}`;
  const app = MCP_URL ? null : createApp();

  async function send(payload: unknown): Promise<{ ok: boolean; status: number; text: string; contentType: string }> {
    const init: RequestInit = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify(payload),
    };
    const res = MCP_URL
      ? await fetch(MCP_URL, init)
      : await app!.request("/mcp", init);
    return {
      ok: res.ok,
      status: res.status,
      text: await res.text(),
      contentType: res.headers.get("content-type") ?? "",
    };
  }

  async function rpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ isError: boolean; data: any }> {
    const { ok, status, text, contentType } = await send({
      jsonrpc: "2.0",
      id: nextId++,
      method: "tools/call",
      params: { name, arguments: args },
    });
    assert.ok(ok, `${name}: HTTP ${status}`);

    const envelope = contentType.includes("text/event-stream")
      ? parseSse(text)
      : (JSON.parse(text) as any);

    if (envelope.error) {
      throw new Error(`${name} RPC error: ${JSON.stringify(envelope.error)}`);
    }

    const result = envelope.result ?? {};
    const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
    const raw = content
      .filter((c) => c.type === "text")
      .map((c) => c.text ?? "")
      .join("");
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
    return { isError: Boolean(result.isError), data: parsed };
  }

  const positionQty = (portfolio: any): number => {
    const rows = (portfolio.positions ?? []) as Array<{ symbol: string; qty: string }>;
    const row = rows.find((p) => p.symbol.toUpperCase() === SYMBOL.toUpperCase());
    return row ? Number(row.qty) : 0;
  };

  const before = await rpc("get_portfolio", {});
  assert.equal(before.isError, false);
  // Money is always a decimal string over the wire, never a JSON number.
  assert.equal(typeof before.data.cash, "string");
  assert.equal(typeof before.data.equity, "string");

  const price = await rpc("get_price", { symbol: SYMBOL });
  assert.equal(price.isError, false, `get_price ${SYMBOL}`);
  assert.equal(typeof price.data.price, "string");

  const session = await rpc("start_session", { duration_minutes: 5 });
  assert.equal(session.isError, false);
  const sessionId = session.data.sessionId as string;
  assert.match(sessionId, /^[0-9a-f-]{36}$/i, "start_session returns a sessionId");
  t.diagnostic(`session ${sessionId}`);

  try {
    const buy = await rpc("place_paper_order", {
      symbol: SYMBOL,
      side: "buy",
      type: "market",
      qty: QTY,
      session_id: sessionId,
      idempotency_key: `${run}-buy`,
    });
    assert.equal(buy.isError, false);
    assert.equal(buy.data.status, "filled", "market buy fills immediately");

    // The same key again must resolve to the same order, not a second fill.
    const dupe = await rpc("place_paper_order", {
      symbol: SYMBOL,
      side: "buy",
      type: "market",
      qty: QTY,
      session_id: sessionId,
      idempotency_key: `${run}-buy`,
    });
    assert.equal(dupe.isError, false);
    assert.equal(dupe.data.duplicate, true, "a reused key is reported as a duplicate");
    assert.equal(dupe.data.orderId, buy.data.orderId);

    const afterBuy = await rpc("get_portfolio", {});
    assert.ok(
      Number(afterBuy.data.cash) < Number(before.data.cash),
      "cash must fall when buying",
    );

    const sell = await rpc("place_paper_order", {
      symbol: SYMBOL,
      side: "sell",
      type: "market",
      qty: QTY,
      session_id: sessionId,
      idempotency_key: `${run}-sell`,
    });
    assert.equal(sell.isError, false);
    assert.equal(sell.data.status, "filled");

    const after = await rpc("get_portfolio", {});
    assert.ok(
      Math.abs(positionQty(after.data) - positionQty(before.data)) < 1e-9,
      "buy then sell of the same qty returns the position to where it started",
    );

    const report = await rpc("end_session", { session_id: sessionId });
    assert.equal(report.isError, false);
    assert.equal(report.data.final, true, "a closed session reports as final");
    assert.ok(report.data.report.trades >= 2, "the session counts both fills");
    assert.equal(typeof report.data.report.feesPaid, "string");

    // Unknown symbols are a structured error an agent can branch on.
    const unknown = await rpc("get_price", { symbol: "ZZZ_NOT_A_REAL_SYMBOL" });
    assert.equal(unknown.isError, true);
    assert.equal(unknown.data.code, "UNKNOWN_SYMBOL");

    // The first live guardrail check: zero notional is refused before any
    // Gateway contact and moves no money.
    const zeroLive = await rpc("request_live_order", {
      symbol: SYMBOL,
      side: "buy",
      notional_usd: "0",
    });
    assert.equal(zeroLive.isError, true);
    assert.equal(zeroLive.data.code, "INVALID_NOTIONAL");
  } finally {
    // Best-effort close even if an assertion above threw.
    await rpc("end_session", { session_id: sessionId }).catch(() => undefined);
  }
});

/** Extracts the first JSON payload from an SSE response body. */
function parseSse(body: string): any {
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) {
      const payload = trimmed.slice("data:".length).trim();
      if (payload && payload !== "[DONE]") return JSON.parse(payload);
    }
  }
  throw new Error(`no JSON payload in SSE body: ${body.slice(0, 200)}`);
}
