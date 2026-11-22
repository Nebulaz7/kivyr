/**
 * The HTTP API: device login, health, and the MCP endpoint.
 *
 * Deliberately small. Everything with a body of logic lives in `auth/`,
 * `paper/` and `server/mcp/`; this file only maps routes to those and decides
 * what a failure looks like on the wire.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { authenticateBearer } from "../auth/agents.ts";
import { approveDeviceFlow, pollDeviceFlow, startDeviceFlow } from "../auth/device.ts";
import { getUserFromAccessToken } from "../auth/supabase-user.ts";
import type { ApiError } from "./contract.ts";
import { handleMcpRequest } from "./mcp/server.ts";

/** Where a CLI login sends the user. The web app, not the API. */
function webBaseUrl(): string {
  return (process.env.KIVYR_WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function createApp(): Hono {
  const app = new Hono();

  /**
   * CORS for the browser.
   *
   * The web app runs on :3000 and this API on :8787, so every request the
   * approval page makes is cross-origin and needs a preflight. Without this the
   * browser blocks the request before it reaches us and the page can only say
   * "could not reach the API".
   *
   * A wildcard origin is safe here because authentication is a bearer token the
   * page attaches explicitly, never a cookie the browser would send on its own.
   * There is nothing for a third-party origin to borrow. Server-to-server and
   * CLI callers send no Origin at all, so this does not affect them.
   */
  app.use(
    "*",
    cors({
      origin: "*",
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "Accept",
        "Last-Event-ID",
        "Mcp-Session-Id",
        "MCP-Protocol-Version",
      ],
      exposeHeaders: ["Mcp-Session-Id"],
      maxAge: 86_400,
    }),
  );

  app.onError((error, c) => {
    console.error(`[api] ${c.req.method} ${c.req.path} failed:`, error);
    const body: ApiError = {
      code: "INTERNAL_ERROR",
      // Never leak a stack to a client; the log has it.
      message: "Something went wrong. Check the API logs.",
    };
    return c.json(body, 500);
  });

  app.get("/health", (c) =>
    c.json({ ok: true, service: "kivyr-api", version: "0.1.0" }),
  );

  // --- Device login ----------------------------------------------------

  app.post("/device/start", async (c) => {
    const body = await readJson(c);
    const agentName =
      typeof body.agent_name === "string" && body.agent_name.trim() !== ""
        ? body.agent_name.trim()
        : "agent";

    const started = await startDeviceFlow(webBaseUrl(), agentName);
    return c.json(started);
  });

  app.post("/device/poll", async (c) => {
    const body = await readJson(c);
    if (typeof body.device_code !== "string" || body.device_code === "") {
      return c.json<ApiError>({ code: "INVALID_ARGUMENT", message: "device_code is required." }, 400);
    }
    return c.json(await pollDeviceFlow(body.device_code));
  });

  app.post("/device/approve", async (c) => {
    const token = bearer(c.req.header("authorization") ?? null);
    if (!token) {
      return c.json<ApiError>({ code: "UNAUTHORIZED", message: "Sign in to approve a login." }, 401);
    }

    const user = await getUserFromAccessToken(token);
    if (!user) {
      return c.json<ApiError>(
        { code: "UNAUTHORIZED", message: "That session is not valid. Sign in again." },
        401,
      );
    }

    const body = await readJson(c);
    if (typeof body.user_code !== "string" || body.user_code === "") {
      return c.json<ApiError>({ code: "INVALID_ARGUMENT", message: "user_code is required." }, 400);
    }

    return c.json(await approveDeviceFlow(body.user_code, user.id));
  });

  // --- MCP -------------------------------------------------------------

  // `all` rather than `post`: the streamable transport also answers GET (SSE)
  // and DELETE (session close), and a stateless server still needs to answer
  // them correctly rather than 405.
  app.all("/mcp", async (c) => {
    const identity = await authenticateBearer(c.req.header("authorization") ?? null);
    if (!identity) {
      return c.json<ApiError>(
        { code: "UNAUTHORIZED", message: "A valid kivyr_ bearer token is required." },
        401,
      );
    }
    return handleMcpRequest(c.req.raw, identity);
  });

  return app;
}

function bearer(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

/**
 * Reads a JSON body, tolerating an empty one.
 *
 * `c.req.json()` throws on an empty body, and several of these routes are valid
 * with no body at all. A malformed body is a 400 that the caller can act on, not
 * an unhandled exception.
 */
async function readJson(c: {
  req: { json: () => Promise<unknown> };
}): Promise<Record<string, unknown>> {
  try {
    const value = await c.req.json();
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
