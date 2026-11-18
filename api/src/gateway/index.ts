/**
 * The Gateway client. Everything that talks to True Markets goes through here.
 *
 * Node-only, and deliberately importable from nowhere but the API service: the
 * signer key and the organization key live on this process and must never reach
 * the browser or the worker.
 */
import { GatewayError } from "./client.ts";
import { clearOrgSession, getOrgSession, type OrgSession } from "./token.ts";

export * from "./assets.ts";
export * from "./client.ts";
export * from "./config.ts";
export * from "./orders.ts";
export * from "./signer.ts";
export * from "./token.ts";
export * from "./users.ts";

/**
 * Runs a call with a fresh-or-cached organization token.
 *
 * The token lives one hour and there is no refresh token, so a 401 means it
 * expired or was revoked. We drop the cache and try exactly once more: retrying
 * further would hammer an endpoint that is rejecting us for a real reason.
 */
export async function withOrgSession<T>(
  run: (session: OrgSession) => Promise<T>,
): Promise<T> {
  const session = await getOrgSession();
  try {
    return await run(session);
  } catch (error) {
    if (error instanceof GatewayError && error.status === 401) {
      clearOrgSession();
      return run(await getOrgSession());
    }
    throw error;
  }
}
