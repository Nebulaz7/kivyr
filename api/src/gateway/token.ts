import { loadOrgApiKey } from "./config.ts";
import { request } from "./client.ts";
import { signChallenge } from "./signer.ts";

export interface OrgSession {
  token: string;
  organizationId: string;
  /** Epoch ms. The token lasts one hour and has no refresh token. */
  expiresAt: number;
}

interface MintResponse {
  access_token: string;
  token_type: string;
  /** Documented as an expiry timestamp, but tolerate a TTL in seconds. */
  expires_in: string;
}

let cached: OrgSession | null = null;

/**
 * Mints (or reuses) an organization token.
 *
 * The token lasts one hour with no refresh token, so we mint a new one shortly
 * before expiry. Kept in memory only: it must never be persisted or logged.
 */
export async function getOrgSession(): Promise<OrgSession> {
  const now = Date.now();
  if (cached && cached.expiresAt - now > 120_000) return cached;

  const key = loadOrgApiKey();
  const timestamp = Math.floor(now / 1000);

  // Must be within 30 seconds of True Markets' clock, or the exchange rejects it.
  const minted = await request<MintResponse>("POST", "/v1/auth/api-key/token", {
    body: {
      key_id: key.key_id,
      timestamp,
      signature: signChallenge(key.private_key, `${key.key_id}.${timestamp}`),
    },
  });

  const claims = decodeJwtClaims(minted.access_token);
  const organizationId = claims?.tm?.organization_id;
  if (!organizationId) {
    throw new Error("organization token has no tm.organization_id claim");
  }

  cached = {
    token: minted.access_token,
    organizationId,
    expiresAt: parseExpiry(minted.expires_in, now),
  };
  return cached;
}

/** Drops the cached token, so the next call re-mints. */
export function clearOrgSession(): void {
  cached = null;
}

function parseExpiry(expiresIn: string | undefined, now: number): number {
  if (!expiresIn) return now + 55 * 60_000;

  const asNumber = Number(expiresIn);
  if (Number.isFinite(asNumber) && asNumber > 0) return now + asNumber * 1000;

  const asDate = Date.parse(expiresIn);
  if (Number.isFinite(asDate)) return asDate;

  return now + 55 * 60_000;
}

interface TokenClaims {
  tm?: { organization_id?: string };
  exp?: number;
}

function decodeJwtClaims(token: string): TokenClaims | null {
  const segment = token.split(".")[1];
  if (!segment) return null;
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as TokenClaims;
  } catch {
    return null;
  }
}
