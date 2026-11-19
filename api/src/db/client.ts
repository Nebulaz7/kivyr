/**
 * A small PostgREST client over `fetch`.
 *
 * Supabase exposes every table as a REST resource and every function as an RPC,
 * which is all the API needs. Using `fetch` rather than `@supabase/supabase-js`
 * keeps the service runnable as bare `node script.ts` with no build step, and
 * makes the wire format explicit — which matters here, because the difference
 * between a numeric arriving as a string and as a JSON number is the difference
 * between a correct ledger and a drifting one.
 *
 * Rule for callers: **select numerics with `::text`**. PostgREST serialises a
 * `numeric` as a JSON number otherwise, and `JSON.parse` turns that into a
 * float.
 */
import { supabaseCredentials } from "./env.ts";

export class DbError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly details: string | null;
  readonly hint: string | null;

  constructor(
    status: number,
    code: string | null,
    message: string,
    details: string | null,
    hint: string | null,
  ) {
    super(message);
    this.name = "DbError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.hint = hint;
  }
}

/** PostgREST filter syntax, e.g. `{ account_id: "eq.<uuid>" }`. */
export type Filters = Record<string, string>;

export type Query = Record<string, string | undefined>;

interface RequestOptions {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Query;
  body?: unknown;
  /** PostgREST `Prefer` header, e.g. `return=representation`. */
  prefer?: string;
}

async function send<T>(path: string, options: RequestOptions): Promise<{ data: T; response: Response }> {
  const { url, serviceRoleKey } = supabaseCredentials();
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) search.set(key, value);
  }
  const query = search.toString();
  const endpoint = `${url}/rest/v1/${path}${query ? `?${query}` : ""}`;

  const headers: Record<string, string> = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: "application/json",
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.prefer) headers.Prefer = options.prefer;

  const response = await fetch(endpoint, {
    method: options.method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (!response.ok) {
    throw await toError(response);
  }

  // 204 No Content from a DELETE, or from a write without return=representation.
  if (response.status === 204) return { data: undefined as T, response };

  const text = await response.text();
  return { data: (text ? JSON.parse(text) : undefined) as T, response };
}

async function toError(response: Response): Promise<DbError> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as {
      code?: string;
      message?: string;
      details?: string | null;
      hint?: string | null;
    };
    return new DbError(
      response.status,
      body.code ?? null,
      body.message ?? text,
      body.details ?? null,
      body.hint ?? null,
    );
  } catch {
    return new DbError(response.status, null, text || response.statusText, null, null);
  }
}

/** Selects rows. `select` is the PostgREST column list, casts included. */
export async function select<T>(
  table: string,
  options: { select?: string; filters?: Filters; query?: Query; limit?: number } = {},
): Promise<T[]> {
  const { data } = await send<T[]>(table, {
    method: "GET",
    query: {
      select: options.select ?? "*",
      ...options.filters,
      limit: options.limit === undefined ? undefined : String(options.limit),
      ...options.query,
    },
  });
  return data ?? [];
}

/**
 * Inserts rows and returns them.
 *
 * `onConflict` asks PostgREST for an upsert; without it a duplicate raises a
 * unique violation (Postgres `23505`), which callers can catch on `DbError`.
 */
export async function insert<T>(
  table: string,
  rows: unknown,
  options: { onConflict?: string; query?: Query } = {},
): Promise<T[]> {
  const { data } = await send<T[]>(table, {
    method: "POST",
    query: {
      on_conflict: options.onConflict,
      ...options.query,
    },
    body: rows,
    prefer: options.onConflict
      ? "return=representation,resolution=merge-duplicates"
      : "return=representation",
  });
  return Array.isArray(data) ? data : [];
}

export async function update<T>(
  table: string,
  filters: Filters,
  patch: Record<string, unknown>,
): Promise<T[]> {
  const { data } = await send<T[]>(table, {
    method: "PATCH",
    query: { ...filters },
    body: patch,
    prefer: "return=representation",
  });
  return Array.isArray(data) ? data : [];
}

export async function remove(table: string, filters: Filters): Promise<void> {
  await send<undefined>(table, { method: "DELETE", query: { ...filters } });
}

/** Calls a `security definer` function. Arguments go as one JSON object. */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data } = await send<T>(`rpc/${fn}`, { method: "POST", body: args });
  return data;
}
