/**
 * Agent authentication for the MCP endpoint.
 *
 * An agent presents a bearer token. We hash it and read one indexed row. The
 * plaintext is never compared, never logged, and never stored.
 */
import { select, update } from "../db/client.ts";
import { hashToken, TOKEN_PREFIX } from "./tokens.ts";

export interface AgentIdentity {
  tokenId: string;
  userId: string;
}

export async function authenticateBearer(header: string | null): Promise<AgentIdentity | null> {
  if (!header) return null;

  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;

  const rows = await select<{ id: string; user_id: string }>("agent_tokens", {
    select: "id,user_id",
    filters: { token_hash: `eq.${hashToken(token)}`, revoked_at: "is.null" },
    limit: 1,
  });

  const row = rows[0];
  if (!row) return null;

  // Best effort: a failed timestamp write must not fail the trade. A revoked
  // token is still rejected, because the revocation was read above.
  void update("agent_tokens", { id: `eq.${row.id}` }, {
    last_used_at: new Date().toISOString(),
  }).catch(() => undefined);

  return { tokenId: row.id, userId: row.user_id };
}
