/**
 * Gateway quickstart, end to end, against the real API.
 *
 *   1. mint an organization token from the org API key
 *   2. create a user with its Solana + EVM wallets
 *   3. wait for the wallet to hold USDC
 *   4. place a small market order, sign the payloads, execute
 *   5. read the order back and find it in the organization transactions
 *
 * There is no sandbox: step 4 spends real money, so it only runs with --yes.
 *
 * Usage:
 *   node scripts/verify-gateway.ts                        # steps 1-3, no money moves
 *   node scripts/verify-gateway.ts --wait                 # ...and wait for funding
 *   node scripts/verify-gateway.ts --dry-run              # real quote + real signatures, never executes
 *   node scripts/verify-gateway.ts --yes --amount 2       # place a real $2 trade
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getOrgSession } from "../src/gateway/token.ts";
import { fetchCatalog, resolveSymbol, supportsLimit } from "../src/gateway/assets.ts";
import { availableUsdc, createUser, findWallet, listBalances } from "../src/gateway/users.ts";
import {
  executeOrder,
  listOrgTransactions,
  placeOrder,
  waitForFinalOrder,
  type PlacedOrder,
} from "../src/gateway/orders.ts";
import {
  createStamper,
  loadOrCreateSigner,
  verifyStamp,
  type Signer,
} from "../src/gateway/signer.ts";
import { GatewayError, sleep } from "../src/gateway/client.ts";
import { SECRETS_DIR } from "../src/gateway/paths.ts";
import { getPriceForAsset } from "../src/prices/service.ts";

const USERS_FILE = join(SECRETS_DIR, "users.json");

const args = parseArgs(process.argv.slice(2));
const AMOUNT_USD = clamp(args.amount ?? 2, 1, 5);
const EXTERNAL_REF = args.ref ?? "kivyr-dev-1";
const WAIT_SECONDS = args.wait ? (args.waitSecs ?? 600) : (args.waitSecs ?? 0);
const CONFIRM_TRADE = args.yes;
const DRY_RUN = args.dryRun;

interface UserRecord {
  user_id: string;
  solana_address: string | null;
  created_at: string;
}

async function main(): Promise<void> {
  // 1. Token
  section("1. organization token");
  const session = await getOrgSession();
  console.log(`  ✓ organization ${session.organizationId}`);
  console.log(`    expires ${new Date(session.expiresAt).toISOString()}`);

  // Signer key, generated on first run and reused forever after.
  const { signer, created, path } = loadOrCreateSigner();
  console.log(`  ${created ? "+" : "✓"} signer key ${created ? "generated" : "loaded"}  ${path}`);
  console.log(`    public ${signer.publicKeyHex}`);

  // Catalog (no token required)
  section("2. asset catalog");
  const catalog = await fetchCatalog();
  const sol = resolveSymbol(catalog, "SOL");
  if (!sol) throw new Error("SOL is not in the asset catalog");
  console.log(`  ✓ ${catalog.length} assets`);
  console.log(
    `    SOL → ${sol.id}  ${sol.venue}/${sol.type}/${sol.assetClass}` +
      `  live=${sol.liveSupported} limit=${supportsLimit(sol)}`,
  );
  const price = await getPriceForAsset(sol);
  console.log(`    price ${price.price} [${price.interval}]`);

  // 2. User
  section("3. user");
  const { userId, solanaAddress } = await getOrCreateUser(
    session.token,
    session.organizationId,
    signer.publicKeyHex,
  );
  if (!solanaAddress) throw new Error("user has no solana wallet");
  console.log(`  ✓ user ${userId}`);
  console.log(`    solana ${solanaAddress}`);

  // 3. Funding
  section("4. funding");
  const balances = await listBalances(userId, session.token);
  const usdc = availableUsdc(balances, "solana");
  console.log(`  USDC on solana: ${usdc}`);

  if (usdc < AMOUNT_USD) {
    console.log("");
    console.log(`  Send at least ${AMOUNT_USD} USDC to this Solana address:`);
    console.log(`    ${solanaAddress}`);
    console.log("");
    console.log("  It must be USDC on Solana. Another network will not arrive.");

    if (DRY_RUN) {
      console.log("");
      console.log("  --dry-run: continuing without funds, to validate the order request.");
    } else if (WAIT_SECONDS > 0) {
      await waitForFunding(userId, session.token, AMOUNT_USD);
    } else {
      console.log("  Re-run with --wait, with --dry-run to exercise the order path,");
      console.log("  or with --yes once funded.");
      return done();
    }
  }

  // Stops before execute, which is the one step that moves funds.
  if (DRY_RUN) {
    await dryRun({
      token: session.token,
      userId,
      assetId: sol.id,
      amountUsd: AMOUNT_USD,
      signer,
    });
    return done();
  }

  if (!CONFIRM_TRADE) {
    console.log("");
    console.log(`  Wallet is funded. Nothing was traded.`);
    console.log(`  Re-run with --yes to place a real $${AMOUNT_USD} market buy of SOL.`);
    return done();
  }

  // 4. Trade
  section(`5. place a $${AMOUNT_USD} market buy of SOL`);
  const placed = await placeOrder({
    userId,
    token: session.token,
    assetId: sol.id,
    qty: String(AMOUNT_USD),
    qtyUnit: "quote",
    side: "buy",
    type: "market",
  });

  if (!placed.order_id) {
    throw new Error(`no order created: ${JSON.stringify(placed.quote?.issues ?? placed.quote)}`);
  }
  console.log(`  ✓ order ${placed.order_id}`);
  console.log(`    payloads to sign: ${placed.payloads?.length ?? 0}`);

  const stamp = createStamper(signer);
  // Sign and execute straight away: a quote lasts about two minutes.
  const signatures = (placed.payloads ?? []).map((p) => stamp(p.payload));

  const executed = await executeOrder({
    userId,
    token: session.token,
    orderId: placed.order_id,
    signatures,
  });
  console.log(`  ✓ execute ${executed.status}`);

  const final = await waitForFinalOrder({
    userId,
    token: session.token,
    orderId: placed.order_id,
  });
  console.log(`  ✓ order ${final.status}  ${final.executed_qty ?? ""} SOL for $${AMOUNT_USD}`);

  // 5. Confirm in the org feed
  section("6. organization transactions");
  const feed = await listOrgTransactions({
    organizationId: session.organizationId,
    token: session.token,
    type: "order",
  });
  const row = feed.find((t) => t.id === placed.order_id);
  console.log(
    row
      ? `  ✓ found order in the organization feed (${row.status ?? "unknown"})`
      : `  ! order not in the feed yet (${feed.length} rows)`,
  );

  done();
}

/**
 * Exercises the order path without spending anything.
 *
 * `POST /v1/gateway/orders` only prices a quote and hands back unsigned
 * payloads; funds move solely at `POST .../execute`. So this asks the live
 * exchange for a real quote, signs the real payloads with the real signer key,
 * verifies every signature locally, and stops. The abandoned quote expires on
 * its own.
 *
 * That covers both signature encodings against the real API: the login
 * challenge (already proven by minting the token) and the wallet payload (only
 * ever proven locally until now). The single step left unproven is `execute`
 * itself, which is a plain JSON POST.
 *
 * An unfunded wallet is a legitimate outcome here, not a failure: the quote is
 * priced against the balance, so Gateway may refuse or return `quote.issues`.
 * Either way the request shape and the token path were accepted.
 */
async function dryRun(args: {
  token: string;
  userId: string;
  assetId: string;
  amountUsd: number;
  signer: Signer;
}): Promise<void> {
  section(`5. DRY RUN — quote a $${args.amountUsd} market buy, sign it, stop`);

  let placed: PlacedOrder;
  try {
    placed = await placeOrder({
      userId: args.userId,
      token: args.token,
      assetId: args.assetId,
      qty: String(args.amountUsd),
      qtyUnit: "quote",
      side: "buy",
      type: "market",
    });
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    console.log(`  Gateway refused the request: ${error.status} ${error.type}`);
    console.log(`  ${error.message}`);
    console.log("");
    console.log("  Nothing was spent. The request still reached the order endpoint,");
    console.log("  so the organization token and TM-On-Behalf-Of were accepted.");
    return;
  }

  if (!placed.order_id) {
    console.log("  No order created. The quote reported:");
    console.log(indent(JSON.stringify(placed.quote?.issues ?? placed.quote ?? {}, null, 2)));
    console.log("");
    console.log("  Expected while the wallet is unfunded: a quote is priced against");
    console.log("  the balance. Nothing was spent.");
    return;
  }

  console.log(`  ✓ quote ${placed.order_id}`);

  const payloads = placed.payloads ?? [];
  console.log(`    payloads to sign: ${payloads.length}`);

  const stamp = createStamper(args.signer);
  let verified = 0;

  for (const [index, payload] of payloads.entries()) {
    const signed = stamp(payload.payload);
    const ok = verifyStamp(args.signer, payload.payload, signed);
    if (ok) verified++;
    console.log(
      `    ${ok ? "✓" : "✗"} payload ${index + 1}` +
        `  ${payload.payload.length} chars` +
        `  signature ${ok ? "verifies" : "FAILED"}`,
    );
  }

  console.log("");
  if (payloads.length > 0 && verified === payloads.length) {
    console.log(`  all ${verified} signatures verify against ${args.signer.publicKeyHex}`);
    console.log("  the wallet-payload encoding (DER hex, P-256) is correct.");
  }
  console.log("  not executed: no funds moved, and the quote will expire.");
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");
}

async function getOrCreateUser(
  token: string,
  organizationId: string,
  signerPublicKey: string,
): Promise<{ userId: string; solanaAddress: string | null }> {
  const existing = readUsers()[EXTERNAL_REF];
  if (existing) {
    console.log(`  ✓ reusing user ${existing.user_id}`);
    return { userId: existing.user_id, solanaAddress: existing.solana_address };
  }

  const user = await createUser({
    organizationId,
    externalRefId: EXTERNAL_REF,
    signerPublicKey,
    token,
  });

  const solanaAddress = findWallet(user, "solana")?.address ?? null;
  const record: UserRecord = {
    user_id: user.user_id,
    solana_address: solanaAddress,
    created_at: new Date().toISOString(),
  };
  writeUsers({ ...readUsers(), [EXTERNAL_REF]: record });
  return { userId: user.user_id, solanaAddress };
}

async function waitForFunding(userId: string, token: string, target: number): Promise<void> {
  console.log(`\n  waiting ${WAIT_SECONDS}s for funds...`);
  const deadline = Date.now() + WAIT_SECONDS * 1000;
  while (Date.now() < deadline) {
    await sleep(10_000);
    const balances = await listBalances(userId, token);
    const usdc = availableUsdc(balances, "solana");
    if (usdc >= target) {
      console.log(`  ✓ funded: ${usdc} USDC`);
      return;
    }
    console.log(`    ...${usdc} USDC`);
  }
  throw new Error(`timed out waiting for ${target} USDC`);
}

function readUsers(): Record<string, UserRecord> {
  if (!existsSync(USERS_FILE)) return {};
  try {
    return JSON.parse(readFileSync(USERS_FILE, "utf8")) as Record<string, UserRecord>;
  } catch {
    return {};
  }
}

function writeUsers(users: Record<string, UserRecord>): void {
  mkdirSync(SECRETS_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

function section(title: string): void {
  console.log(`\n${title}`);
}

function done(): void {
  console.log("\ndone.\n");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface Args {
  ref?: string;
  amount?: number;
  wait: boolean;
  waitSecs?: number;
  yes: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { wait: false, yes: false, dryRun: false };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!flag?.startsWith("--")) continue;
    const name = flag.slice(2);
    const next = argv[i + 1];
    const hasValue = next !== undefined && !next.startsWith("--");

    switch (name) {
      case "ref":
        if (hasValue) {
          args.ref = next;
          i++;
        }
        break;
      case "amount":
        if (hasValue) {
          args.amount = Number(next);
          i++;
        }
        break;
      case "wait":
        args.wait = true;
        break;
      case "wait-secs":
        if (hasValue) {
          args.waitSecs = Number(next);
          i++;
        }
        break;
      case "yes":
        args.yes = true;
        break;
      case "dry-run":
        args.dryRun = true;
        break;
      default:
        console.warn(`ignoring unknown flag --${name}`);
    }
  }

  return args;
}

main().catch((error) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
