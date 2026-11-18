/**
 * Supabase configuration.
 *
 * Read lazily rather than at module scope: a top-level throw would break a
 * build or a prerender pass that never touches auth, and the error is far more
 * useful next to the request that needed it.
 */
export function supabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL is not set. Copy app/.env.example to app/.env.local and fill it in.",
    );
  }
  return url;
}

export function supabaseAnonKey(): string {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY is not set. Copy app/.env.example to app/.env.local and fill it in.",
    );
  }
  return key;
}
