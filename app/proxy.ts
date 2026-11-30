import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session on every request and redirects signed-out
 * visitors away from the app.
 *
 * Named `proxy` rather than `middleware`: the `middleware.ts` convention is
 * deprecated in Next 16.
 *
 * The cookie write is the important part. Server Components cannot set cookies,
 * so if this does not run, an expired access token is never refreshed and the
 * user is silently signed out mid-session.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    // Auth is not configured yet. Let the page render and surface the error
    // itself rather than failing every request in the app.
    return response;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() revalidates the token with the auth server. Do not swap in
  // getSession() here: it reads the cookie without verifying it, which is not
  // safe for an authorization decision.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  // Marketing and onboarding pages stay readable while signed out: the
  // quickstart is what convinces a visitor to create an account at all.
  const isPublic =
    path === "/" ||
    path.startsWith("/login") ||
    path.startsWith("/auth") ||
    path.startsWith("/quickstart") ||
    path.startsWith("/marketplace");

  if (!user && !isPublic) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/login";
    // Send them back where they were headed once they sign in.
    redirect.searchParams.set("next", path);
    return NextResponse.redirect(redirect);
  }

  if (user && path.startsWith("/login")) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/dashboard";
    redirect.search = "";
    return NextResponse.redirect(redirect);
  }

  return response;
}

export const config = {
  // Skip static assets: without this, auth redirects can block CSS and JS.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
