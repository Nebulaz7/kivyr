import { API_BASE_URL } from "./config.ts";

/** Every True Markets error has the same shape. Branch on `type`, never `message`. */
export class GatewayError extends Error {
  readonly status: number;
  readonly type: string;
  readonly requestId?: string;
  readonly body: unknown;

  constructor(status: number, type: string, message: string, requestId?: string, body?: unknown) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
    this.type = type;
    this.requestId = requestId;
    this.body = body;
  }
}

export interface RequestOptions {
  body?: unknown;
  /** Organization token. Omit for public endpoints such as the asset catalog. */
  token?: string;
  /** user_id this call acts for. Omitted for organization-wide calls. */
  onBehalfOf?: string;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal;
  /** Retries only on 503, which Gateway uses for "wallets not ready yet". */
  retries?: number;
}

export async function request<T>(
  method: "GET" | "POST" | "DELETE" | "PATCH",
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const url = buildUrl(path, options.query);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.onBehalfOf) headers["TM-On-Behalf-Of"] = options.onBehalfOf;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const attempts = (options.retries ?? 0) + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const response = await fetch(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });

    const text = await response.text();
    const parsed: unknown = text ? safeJson(text) : undefined;

    if (response.ok) return parsed as T;

    if (response.status === 503 && attempt < attempts) {
      lastError = new GatewayError(503, "unavailable", "wallets not ready", undefined, parsed);
      await sleep(2000);
      continue;
    }

    const detail = (parsed ?? {}) as { type?: string; message?: string; request_id?: string };
    throw new GatewayError(
      response.status,
      detail.type ?? "http_error",
      detail.message ?? `${method} ${path} failed with ${response.status}`,
      detail.request_id,
      parsed,
    );
  }

  throw lastError instanceof Error ? lastError : new Error(`${method} ${path} failed`);
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = new URL(path, API_BASE_URL);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
