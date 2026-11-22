/**
 * Agent bearer tokens.
 *
 * The plaintext token exists in exactly two places: the response that creates
 * it, and the CLI that receives it. The database only ever holds a SHA-256 hash,
 * so a database dump does not hand out trading access.
 *
 * There is no salt and no bcrypt, deliberately. These are 256-bit random values,
 * not user-chosen passwords, so there is nothing to guess and nothing to
 * enumerate — a fast hash is the right tool. Salting would also break the lookup,
 * which is `where token_hash = sha256(presented)`, one indexed read.
 */
import { createHash, randomBytes } from "node:crypto";

/** Makes a token recognisable in logs, and scannable by secret scanners. */
export const TOKEN_PREFIX = "kivyr_";

export interface IssuedToken {
  /** Shown once to the agent. Never stored. */
  token: string;
  /** First characters, for the dashboard list. Safe to store. */
  tokenPrefix: string;
  tokenHash: string;
}

export function generateToken(): IssuedToken {
  const secret = randomBytes(32).toString("base64url");
  const token = `${TOKEN_PREFIX}${secret}`;
  return {
    token,
    tokenPrefix: token.slice(0, TOKEN_PREFIX.length + 6),
    tokenHash: hashToken(token),
  };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * A short code a human types from another device.
 *
 * The alphabet excludes I, O, 0 and 1 because this gets read off a terminal and
 * typed into a browser, and those four are where that goes wrong.
 */
const USER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateUserCode(): string {
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += USER_CODE_ALPHABET[bytes[i]! % USER_CODE_ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** `abcd-1234` and `ABCD1234` address the same code. */
export function normalizeUserCode(input: string): string {
  const cleaned = input.replace(/[\s-]/g, "").toUpperCase();
  if (cleaned.length !== 8) return "";
  return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}

export function generateDeviceCode(): string {
  return randomBytes(32).toString("base64url");
}
