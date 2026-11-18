import { request } from "./client.ts";

export interface Wallet {
  address: string;
  chain_family: string;
}

export interface GatewayUser {
  user_id: string;
  external_ref_id?: string;
  created_at?: string;
  wallets?: Wallet[];
}

export interface Balance {
  symbol: string;
  chain?: string;
  available?: string;
  [key: string]: unknown;
}

/**
 * Creates one user and their wallets. `external_ref_id` is our own id for the
 * customer, and sending the same one again returns the same user, which makes
 * this safe to retry.
 *
 * A 503 means the wallets are still provisioning; the same request finishes
 * them, so we retry rather than surfacing it.
 */
export async function createUser(args: {
  organizationId: string;
  externalRefId: string;
  signerPublicKey: string;
  token: string;
}): Promise<GatewayUser> {
  const user = await request<GatewayUser>(
    "POST",
    `/v1/account/organizations/${args.organizationId}/users`,
    {
      token: args.token,
      body: {
        external_ref_id: args.externalRefId,
        signer_public_key: args.signerPublicKey,
      },
      retries: 4,
    },
  );

  if (!user.user_id) throw new Error("create user returned no user_id");
  return user;
}

export async function listBalances(userId: string, token: string): Promise<Balance[]> {
  const response = await request<{ data: Balance[] }>("GET", "/v1/gateway/balances", {
    token,
    onBehalfOf: userId,
  });
  return response.data ?? [];
}

/** Available USDC on the given chain, as the catalog reports it. */
export function availableUsdc(balances: Balance[], chain = "solana"): number {
  const match = balances.find(
    (b) => b.symbol?.toUpperCase() === "USDC" && (!chain || b.chain === chain),
  );
  return Number(match?.available ?? 0);
}

export function findWallet(user: GatewayUser, chainFamily: string): Wallet | null {
  return user.wallets?.find((w) => w.chain_family === chainFamily) ?? null;
}
