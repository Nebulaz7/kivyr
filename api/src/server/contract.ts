/**
 * The wire contract between the API, the CLI and the browser.
 *
 * These are the only shapes that cross a process boundary. Keeping them in one
 * file means the CLI (which cannot import from `api/`) has a single reference to
 * copy, and the API has a single place to change.
 *
 * Numbers are notably absent. Everything that looks like money or a quantity is
 * a decimal string, because a JSON number is a float and a float is a drifting
 * ledger.
 */

/** How long a CLI has to finish a login before the device code expires. */
export const DEVICE_CODE_TTL_SECONDS = 900;

/** How often the CLI should poll while waiting for approval. */
export const POLL_INTERVAL_SECONDS = 2;

/** `POST /device/start` */
export interface DeviceStartRequest {
  /** Shown on the approval screen, e.g. "Claude Desktop". Cosmetic only. */
  agent_name?: string;
}

export interface DeviceStartResponse {
  /** Secret the CLI holds. Never shown to a human, never typed. */
  device_code: string;
  /** Short code the human types into the browser. */
  user_code: string;
  /** Where to type it, e.g. `http://localhost:3000/link`. */
  verification_uri: string;
  expires_in: number;
  /** Seconds to wait between polls, so a client cannot hot-loop. */
  interval: number;
}

/** `POST /device/poll` */
export interface DevicePollRequest {
  device_code: string;
}

export interface DeviceReady {
  status: "ready";
  /** The agent bearer token. Returned exactly once, never stored in plaintext. */
  token: string;
  token_prefix: string;
  user: { id: string; email: string | null };
}

export type DevicePollResponse =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "denied" }
  | DeviceReady;

/** `POST /device/approve`, authenticated with the browser's Supabase session. */
export interface DeviceApproveRequest {
  user_code: string;
}

export interface DeviceApproveResponse {
  approved: boolean;
  /**
   * Machine-readable why not, e.g. `invalid_code`, `not_found`, `expired`,
   * `already_approved`. Present only when `approved` is false.
   */
  reason?: string;
}

/** The uniform error body every non-2xx JSON response uses. */
export interface ApiError {
  code: string;
  message: string;
}
