/**
 * Supabase credentials for the API service.
 *
 * Node does not read `.env` on its own, and the API runs as plain
 * `node script.ts` with no bundler or loader, so the file is parsed here. That
 * matches what `scripts/check-db.ts` already does, and it keeps the rule
 * visible: the service role key lives in `api/.env`, never in `app/`, and never
 * behind a `NEXT_PUBLIC_` name.
 *
 * The project URL is shared with the web app, so it falls back to
 * `app/.env.local` when the API has not been given its own copy. The service
 * role key is never shared with anything.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const API_DIR = resolve(HERE, "../..");
const APP_DIR = resolve(API_DIR, "../app");

const API_ENV = resolve(API_DIR, ".env");
const APP_ENV = resolve(APP_DIR, ".env.local");

let cache: { url: string; serviceRoleKey: string } | null = null;

export interface SupabaseCredentials {
  url: string;
  serviceRoleKey: string;
}

export function supabaseCredentials(): SupabaseCredentials {
  if (cache) return cache;

  const apiEnv = readEnvFile(API_ENV);
  const appEnv = readEnvFile(APP_ENV);

  const url =
    process.env.SUPABASE_URL ??
    apiEnv.get("SUPABASE_URL") ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    appEnv.get("NEXT_PUBLIC_SUPABASE_URL");

  if (!url) {
    throw new Error(
      `Found no Supabase URL. Expected SUPABASE_URL in ${API_ENV}, ` +
        `or NEXT_PUBLIC_SUPABASE_URL in ${APP_ENV}.`,
    );
  }

  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? apiEnv.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!serviceRoleKey) {
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY is not set.\n` +
        `  Add it to ${API_ENV}:\n\n` +
        `    SUPABASE_SERVICE_ROLE_KEY=<service_role secret>\n\n` +
        `  Copy it from Supabase -> Project Settings -> API -> Project API keys.\n` +
        `  It must never be prefixed NEXT_PUBLIC_, never live in app/, and never\n` +
        `  be committed. The paper write path refuses to run without it.`,
    );
  }

  cache = { url: url.replace(/\/+$/, ""), serviceRoleKey };
  return cache;
}

/**
 * The anon key, used for one thing only: asking Supabase to validate a user's
 * access token during the device-login approval.
 *
 * It is public by design, but it is still read from the app's env rather than
 * being inlined, so there is one place to rotate it.
 */
export function supabaseAnonKey(): string {
  const apiEnv = readEnvFile(API_ENV);
  const appEnv = readEnvFile(APP_ENV);

  const key =
    process.env.SUPABASE_ANON_KEY ??
    apiEnv.get("SUPABASE_ANON_KEY") ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    appEnv.get("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  if (!key) {
    throw new Error(
      `Found no Supabase anon key. Expected SUPABASE_ANON_KEY in ${API_ENV}, ` +
        `or NEXT_PUBLIC_SUPABASE_ANON_KEY in ${APP_ENV}.`,
    );
  }
  return key;
}

function readEnvFile(path: string): Map<string, string> {
  const values = new Map<string, string>();
  if (!existsSync(path)) return values;

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match?.[1]) continue;
    values.set(match[1], (match[2] ?? "").replace(/^["']|["']$/g, ""));
  }
  return values;
}

/** Test seam: drop the memoised credentials after changing env. */
export function resetCredentialsCache(): void {
  cache = null;
}
