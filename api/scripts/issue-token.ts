/**
 * Mints an agent token directly, for development.
 *
 * The device flow is the real path: a human approves a CLI in the browser and the
 * API issues the token. This script skips that, which is exactly what you want
 * while building an MCP client and exactly what you never ship as a feature.
 *
 * Usage:
 *   node scripts/issue-token.ts                      # most recent profile
 *   node scripts/issue-token.ts --email you@example.com
 *   node scripts/issue-token.ts --user-id <uuid> --name "Claude Desktop"
 *
 * The token is printed once. It is stored only as a hash, so it cannot be
 * recovered — mint another if you lose it.
 */
import { insert, select } from "../src/db/client.ts";
import { supabaseCredentials } from "../src/db/env.ts";
import { generateToken } from "../src/auth/tokens.ts";

interface Args {
  userId?: string;
  email?: string;
  name?: string;
}

async function main(): Promise<void> {
  supabaseCredentials();
  const args = parseArgs(process.argv.slice(2));

  const userId = await resolveUserId(args);
  const name = args.name ?? "dev token";

  const issued = generateToken();
  await insert("agent_tokens", {
    user_id: userId,
    name,
    token_hash: issued.tokenHash,
    token_prefix: issued.tokenPrefix,
  });

  console.log(`\nissued a token for ${userId} (${name})\n`);
  console.log(`  ${issued.token}\n`);
  console.log("Set it on the MCP endpoint:");
  console.log(`  curl -H "Authorization: Bearer ${issued.tokenPrefix}…" http://localhost:8787/mcp\n`);
  console.log("Or let the CLI store it:  npx kivyr login");
}

async function resolveUserId(args: Args): Promise<string> {
  if (args.userId) return args.userId;

  const filters: Record<string, string> = {};
  if (args.email) filters.email = `eq.${args.email.trim().toLowerCase()}`;

  const rows = await select<{ id: string; email: string | null }>("profiles", {
    select: "id,email",
    filters,
    query: { order: "created_at.desc" },
    limit: 1,
  });

  const row = rows[0];
  if (!row) {
    throw new Error(
      args.email
        ? `no profile for ${args.email}. Sign in once at http://localhost:3000/login.`
        : "no profiles yet. Sign in once at http://localhost:3000/login.",
    );
  }
  return row.id;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--user-id") out.userId = argv[++i];
    else if (arg === "--email") out.email = argv[++i];
    else if (arg === "--name") out.name = argv[++i];
  }
  return out;
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  // Exit code, not process.exit(): open undici sockets plus a hard exit trips a
  // libuv assertion on Windows.
  process.exitCode = 1;
});
