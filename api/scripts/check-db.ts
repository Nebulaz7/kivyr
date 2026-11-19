/**
 * Read-only health check for the Supabase database.
 *
 * Answers one question after pasting `database/apply-all.sql`: did every table
 * land, and is the asset seed there?
 *
 * It runs on the **anon key**, so it doubles as a check that RLS is behaving:
 * public reference tables (assets, skills) must be readable, user-owned tables
 * must return an empty list rather than somebody else's rows, and device_codes
 * must be refused outright.
 *
 * Usage:
 *   node scripts/check-db.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV_FILE = resolve(HERE, "../../app/.env.local");

/** Tables the anon key should be able to read a (possibly empty) list from. */
const USER_TABLES = [
  "profiles",
  "paper_accounts",
  "guardrails",
  "agent_tokens",
  "sessions",
  "paper_orders",
  "paper_fills",
  "positions",
  "equity_snapshots",
  "live_orders",
  "user_skills",
];

/** Reference data, readable by everyone. */
const PUBLIC_TABLES = ["assets", "skills"];

/** Must never be readable with the anon key. */
const DENIED_TABLES = ["device_codes"];

type Result = { table: string; state: string; note: string; ok: boolean };

async function main(): Promise<void> {
  const { url, key } = loadEnv();
  console.log(`project ${new URL(url).host}`);

  const results: Result[] = [];

  for (const table of PUBLIC_TABLES) {
    results.push(await probe(url, key, table, "public"));
  }
  for (const table of USER_TABLES) {
    results.push(await probe(url, key, table, "user"));
  }
  for (const table of DENIED_TABLES) {
    results.push(await probe(url, key, table, "denied"));
  }

  console.log("");
  const width = Math.max(...results.map((r) => r.table.length));
  for (const r of results) {
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.table.padEnd(width)}  ${r.state.padEnd(10)} ${r.note}`);
  }

  const missing = results.filter((r) => !r.ok);
  console.log("");
  if (missing.length === 0) {
    console.log("all tables present.");
    return;
  }

  console.log(`${missing.length} of ${results.length} tables are not as expected.`);
  console.log("");
  console.log("If these are missing, apply the migrations:");
  console.log("  node database/bundle.mjs   -> write database/apply-all.sql");
  console.log("  then paste that file into the Supabase SQL editor and run it.");
  process.exitCode = 1;
}

async function probe(
  url: string,
  key: string,
  table: string,
  expectation: "public" | "user" | "denied",
): Promise<Result> {
  const response = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: "count=exact",
    },
  });

  if (expectation === "denied") {
    // A missing table and a refused table both mean "no data leaked", but they
    // are different problems, so distinguish them by the error body.
    if (response.status === 404) {
      return { table, state: "missing", note: "table does not exist", ok: false };
    }
    return { table, state: "denied", note: `HTTP ${response.status}, as intended`, ok: response.ok === false };
  }

  if (response.status === 404) {
    return { table, state: "missing", note: "table does not exist", ok: false };
  }

  if (!response.ok) {
    // `authenticated` holds the grant, `anon` does not: the migrations revoke
    // every privilege from anon, so PostgREST refuses outright instead of
    // returning an RLS-filtered empty list. Both outcomes mean no data leaked.
    const refused = response.status === 401 || response.status === 403;
    if (expectation === "user" && refused) {
      return { table, state: "denied", note: "no anon grant, as intended", ok: true };
    }
    return { table, state: "error", note: `HTTP ${response.status}`, ok: false };
  }

  const rows = (await response.json()) as unknown[];
  const total = totalFromRange(response.headers.get("content-range"));

  if (expectation === "public") {
    const empty = total === 0;
    const note = !empty
      ? "readable"
      : table === "assets"
        ? "empty — the asset seed has not run"
        : "empty, as expected until seeded";
    return {
      table,
      state: total === null ? "readable" : `${total} rows`,
      note,
      ok: true,
    };
  }

  return {
    table,
    state: "readable",
    note: rows.length === 0 ? "empty for anon, as RLS intends" : "unexpected rows for anon",
    ok: rows.length === 0,
  };
}

function totalFromRange(header: string | null): number | null {
  if (!header) return null;
  const slash = header.lastIndexOf("/");
  if (slash === -1) return null;
  const value = header.slice(slash + 1).trim();
  if (!/^\d+$/.test(value)) return null;
  return Number(value);
}

function loadEnv(): { url: string; key: string } {
  if (!existsSync(ENV_FILE)) {
    throw new Error(`${ENV_FILE} is missing. Copy app/.env.example to app/.env.local.`);
  }

  const values = new Map<string, string>();
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match?.[1]) continue;
    values.set(match[1], (match[2] ?? "").replace(/^["']|["']$/g, ""));
  }

  const url = values.get("NEXT_PUBLIC_SUPABASE_URL");
  const key = values.get("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set in app/.env.local");
  if (!key) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set in app/.env.local");

  return { url: url.replace(/\/+$/, ""), key };
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
