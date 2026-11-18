import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseAnonKey, supabaseUrl } from "./env";

/**
 * Server client, tied to the request's cookies.
 *
 * Must be created per request: never hoist it into a module-level singleton, or
 * one user's session leaks into another's render.
 */
export async function createServerSupabase() {
  const cookieStore = await cookies();

  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies. This is expected when a
          // token refresh happens during a render; the proxy refreshes the
          // session on the next request instead, so swallowing it is correct.
        }
      },
    },
  });
}
