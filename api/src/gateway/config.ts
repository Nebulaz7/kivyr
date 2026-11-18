import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO_ROOT } from "./paths.ts";

/**
 * The organization API key the dashboard downloads. It signs the login
 * challenge only; it never signs a wallet payload (that is the signer key).
 */
export interface OrgApiKeyFile {
  key_id: string;
  private_key: { kty: string; crv: string; x: string; y: string; d: string };
  label?: string;
  fingerprint?: string;
}

/**
 * The signer key. Its public half is registered on every user we create, so a
 * user can only ever sign with the key it was created with. Losing it means
 * losing control of that user's wallet.
 */
export interface SignerKeyFile {
  /** Compressed public key, 66 hex chars. */
  signer_public_key: string;
  /** Private scalar, 32 bytes as hex. */
  signer_private_key: string;
}

export const API_BASE_URL =
  process.env.TM_API_BASE_URL ?? "https://api.truemarkets.co";

export function loadOrgApiKey(): OrgApiKeyFile {
  const fromEnv = process.env.TM_KEY_FILE;
  const path = fromEnv
    ? resolve(fromEnv)
    : findDefaultOrgKeyFile();

  if (!existsSync(path)) throw new Error(`Organization API key not found at ${path}`);

  const key = JSON.parse(readFileSync(path, "utf8")) as OrgApiKeyFile;
  if (!key.key_id || !key.private_key?.d) {
    throw new Error(`${path} is not an organization API key file (missing key_id/private_key)`);
  }
  return key;
}

function findDefaultOrgKeyFile(): string {
  const matches = readdirSync(REPO_ROOT).filter(
    (f) => f.startsWith("truemarkets-org-api-key-") && f.endsWith(".json"),
  );
  if (matches.length === 1) return join(REPO_ROOT, matches[0]!);
  if (matches.length > 1) {
    throw new Error(
      `Found ${matches.length} organization API key files at the repo root. Set TM_KEY_FILE to choose one.`,
    );
  }
  throw new Error(
    "No organization API key found. Drop the dashboard's key file at the repo root " +
      "or set TM_KEY_FILE=/path/to/key.json",
  );
}
