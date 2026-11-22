/**
 * Validating a Supabase access token.
 *
 * The device-login approval comes from the browser, which already holds a
 * Supabase session. The API has to know which user that session belongs to, and
 * the authoritative answer is Supabase's own `/auth/v1/user` endpoint, which
 * revalidates the token server-side.
 *
 * Verifying the JWT locally would mean holding the project's JWT secret in the
 * API and reimplementing its checks. One round trip on a rare action (approving
 * a CLI login) is a better trade than a second place that can be wrong.
 */
import { supabaseAnonKey, supabaseCredentials } from "../db/env.ts";

export interface SupabaseUser {
  id: string;
  email: string | null;
}

export async function getUserFromAccessToken(accessToken: string): Promise<SupabaseUser | null> {
  if (!accessToken) return null;
  const { url } = supabaseCredentials();

  const response = await fetch(`${url}/auth/v1/user`, {
    headers: {
      apikey: supabaseAnonKey(),
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) return null;

  const body = (await response.json()) as { id?: unknown; email?: unknown };
  if (typeof body.id !== "string") return null;

  return {
    id: body.id,
    email: typeof body.email === "string" ? body.email : null,
  };
}
