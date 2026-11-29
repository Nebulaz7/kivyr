"use client";

import { createBrowserClient } from "@supabase/ssr";
import { supabaseAnonKey, supabaseUrl } from "./env";

/**
 * Browser client. Used only for reads the dashboard subscribes to and for
 * realtime; all writes that matter go through server actions or the API.
 *
 * One instance for the whole tab. Realtime holds a websocket per client, so
 * constructing a fresh client on every render would open duplicate sockets and
 * duplicate subscriptions. Supabase recommends a module-level singleton for
 * exactly this reason.
 */
let browserClient: ReturnType<typeof createBrowserClient> | null = null;

export function createClient(): ReturnType<typeof createBrowserClient> {
  if (!browserClient) {
    browserClient = createBrowserClient(supabaseUrl(), supabaseAnonKey());
  }
  return browserClient;
}
