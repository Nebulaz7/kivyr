/**
 * The `gh auth login` flow, in four calls.
 *
 *   1. CLI    POST /device/start    -> gets device_code (secret) + user_code (short)
 *   2. Human  opens /link, signs in, types user_code, approves
 *   3. API    marks the row approved and binds it to a user id
 *   4. CLI    POST /device/poll     -> trades device_code for an agent token, once
 *
 * Two codes rather than one because they have opposite requirements. The
 * device_code is long and secret and never seen by a human; the user_code is
 * short, readable, and is precisely the thing a shoulder-surfer can see. Keeping
 * them separate means seeing one grants nothing.
 */
import { DbError, insert, select, update } from "../db/client.ts";
import {
  DEVICE_CODE_TTL_SECONDS,
  POLL_INTERVAL_SECONDS,
  type DeviceApproveResponse,
  type DevicePollResponse,
  type DeviceStartResponse,
} from "../server/contract.ts";
import { generateDeviceCode, generateToken, generateUserCode, normalizeUserCode } from "./tokens.ts";

interface DeviceRow {
  device_code: string;
  user_code: string;
  user_id: string | null;
  status: "pending" | "approved" | "denied" | "consumed" | "expired";
  agent_name: string | null;
  expires_at: string;
}

const COLUMNS = "device_code,user_code,user_id,status,agent_name,expires_at";

export async function startDeviceFlow(
  baseUrl: string,
  agentName: string,
): Promise<DeviceStartResponse> {
  const deviceCode = generateDeviceCode();
  const expiresAt = new Date(Date.now() + DEVICE_CODE_TTL_SECONDS * 1000).toISOString();

  // The user_code is only 40 bits, so a collision is possible and must be
  // handled rather than assumed away. Retrying on the unique violation is the
  // whole fix.
  for (let attempt = 0; attempt < 6; attempt++) {
    const userCode = generateUserCode();
    try {
      await insert("device_codes", {
        device_code: deviceCode,
        user_code: userCode,
        agent_name: agentName,
        status: "pending",
        expires_at: expiresAt,
      });
      return {
        device_code: deviceCode,
        user_code: userCode,
        verification_uri: `${baseUrl}/link`,
        expires_in: DEVICE_CODE_TTL_SECONDS,
        interval: POLL_INTERVAL_SECONDS,
      };
    } catch (error) {
      if (error instanceof DbError && error.code === "23505") continue;
      throw error;
    }
  }

  throw new Error("could not allocate a user code after 6 attempts");
}

export async function approveDeviceFlow(
  rawUserCode: string,
  userId: string,
): Promise<DeviceApproveResponse> {
  const userCode = normalizeUserCode(rawUserCode);
  if (!userCode) return { approved: false, reason: "invalid_code" };

  const rows = await select<DeviceRow>("device_codes", {
    select: COLUMNS,
    filters: { user_code: `eq.${userCode}` },
    limit: 1,
  });
  const row = rows[0];
  if (!row) return { approved: false, reason: "not_found" };

  if (row.status !== "pending") return { approved: false, reason: `already_${row.status}` };

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await update("device_codes", { device_code: `eq.${row.device_code}` }, { status: "expired" });
    return { approved: false, reason: "expired" };
  }

  await update("device_codes", { device_code: `eq.${row.device_code}` }, {
    status: "approved",
    user_id: userId,
    approved_at: new Date().toISOString(),
  });

  return { approved: true };
}

export async function pollDeviceFlow(deviceCode: string): Promise<DevicePollResponse> {
  const rows = await select<DeviceRow>("device_codes", {
    select: COLUMNS,
    filters: { device_code: `eq.${deviceCode}` },
    limit: 1,
  });
  const row = rows[0];
  if (!row) return { status: "expired" };

  if (row.status === "pending") {
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await update("device_codes", { device_code: `eq.${row.device_code}` }, { status: "expired" });
      return { status: "expired" };
    }
    return { status: "pending" };
  }

  if (row.status === "denied") return { status: "denied" };
  if (row.status !== "approved" || !row.user_id) return { status: "expired" };

  // Claim the approval before minting. Two CLIs polling the same device_code
  // must not both get a token; the conditional update makes exactly one succeed.
  const claimed = await update<DeviceRow>(
    "device_codes",
    { device_code: `eq.${deviceCode}`, status: "eq.approved" },
    { status: "consumed" },
  );
  if (claimed.length === 0) return { status: "expired" };

  const issued = generateToken();
  await insert("agent_tokens", {
    user_id: row.user_id,
    name: row.agent_name ?? "agent",
    token_hash: issued.tokenHash,
    token_prefix: issued.tokenPrefix,
  });

  const profiles = await select<{ email: string | null }>("profiles", {
    select: "email",
    filters: { id: `eq.${row.user_id}` },
    limit: 1,
  });

  return {
    status: "ready",
    token: issued.token,
    token_prefix: issued.tokenPrefix,
    user: { id: row.user_id, email: profiles[0]?.email ?? null },
  };
}
