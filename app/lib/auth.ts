import "server-only";

import { redirect } from "next/navigation";
import { createServerSupabase } from "./supabase/server";

export type CurrentUser = {
  id: string;
  email: string | null;
};

/**
 * The signed-in user, or a redirect to /login.
 *
 * `use cache: private` is what makes this legal under Cache Components: it may
 * read cookies and headers, and its result stays in the browser rather than on
 * a shared server cache. Any page calling this still needs a <Suspense>
 * boundary around the part that uses it.
 */
export async function getCurrentUser(): Promise<CurrentUser> {
  "use cache: private";

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  return { id: user.id, email: user.email ?? null };
}
