/**
 * The API calls the CLI makes.
 *
 * Types are duplicated from `api/src/server/contract.ts` rather than imported:
 * the CLI is published as a standalone package and must not depend on a private
 * workspace path. They are three tiny shapes; keeping them in sync is cheaper
 * than the packaging alternative.
 */
import type { StoredConfig } from "./config.js";

export interface DeviceStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type DevicePoll =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "denied" }
  | {
      status: "ready";
      token: string;
      token_prefix: string;
      user: { id: string; email: string | null };
    };

export async function startDeviceFlow(apiUrl: string, agentName: string): Promise<DeviceStart> {
  const response = await fetch(`${apiUrl}/device/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agent_name: agentName }),
  });
  if (!response.ok) throw await toError(response, "Could not start login");
  return (await response.json()) as DeviceStart;
}

export async function pollDeviceFlow(apiUrl: string, deviceCode: string): Promise<DevicePoll> {
  const response = await fetch(`${apiUrl}/device/poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ device_code: deviceCode }),
  });
  if (!response.ok) throw await toError(response, "Could not check login status");
  return (await response.json()) as DevicePoll;
}

/**
 * Calls one MCP tool over the streamable HTTP endpoint.
 *
 * The endpoint answers JSON when the server has `enableJsonResponse` set, but
 * falls back to SSE, so both are handled. There is no initialize handshake: the
 * server is stateless and the token on each request is the whole identity.
 */
export async function callTool(
  config: StoredConfig,
  name: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const response = await fetch(`${config.apiUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${config.token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  if (response.status === 401) {
    throw new Error("Your token was rejected. Run: npx kivyr login");
  }
  if (!response.ok) throw await toError(response, `Tool ${name} failed`);

  const body = await readJsonRpcBody(response);
  const content = body?.result?.content;
  if (body?.error) {
    throw new Error(String(body.error.message ?? "Tool call failed"));
  }

  const textPart = Array.isArray(content)
    ? content.find((part) => part && part.type === "text")
    : undefined;
  if (!textPart || typeof textPart.text !== "string") return body?.result ?? null;

  try {
    const parsed: unknown = JSON.parse(textPart.text);
    if (body?.result?.isError) {
      const message =
        parsed && typeof parsed === "object" && "message" in parsed
          ? String((parsed as { message: unknown }).message)
          : textPart.text;
      throw new Error(message);
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && error.message !== textPart.text) throw error;
    return textPart.text;
  }
}

interface JsonRpcEnvelope {
  result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
  error?: { message?: string };
}

/** Accepts either a plain JSON body or an SSE stream of `data:` lines. */
async function readJsonRpcBody(response: Response): Promise<JsonRpcEnvelope | null> {
  const contentType = response.headers.get("content-type") ?? "";
  const raw = await response.text();

  if (contentType.includes("text/event-stream")) {
    const line = raw
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter((l) => l !== "" && l !== "[DONE]")
      .pop();
    return line ? (JSON.parse(line) as JsonRpcEnvelope) : null;
  }

  return raw ? (JSON.parse(raw) as JsonRpcEnvelope) : null;
}

async function toError(response: Response, prefix: string): Promise<Error> {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { code?: string; message?: string };
    const detail = body.message ?? text;
    return new Error(`${prefix}: ${body.code ? `[${body.code}] ` : ""}${detail}`);
  } catch {
    return new Error(`${prefix}: ${response.status} ${text || response.statusText}`);
  }
}
