import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { LinkForm } from "./form";

/**
 * Device-login approval, the browser half of `npx kivyr login`.
 *
 * The session read is inside <Suspense> because Cache Components treats reading
 * cookies during prerender as a build error. Same rule the dashboard follows.
 */
export default function LinkPage() {
  return (
    <main className="mx-auto w-full max-w-md px-6 py-16">
      <h1 className="text-xl font-semibold tracking-tight">Connect an agent</h1>
      <p className="mt-1 text-sm text-neutral-500">
        Enter the code your terminal printed. Approving binds that CLI to this account.
      </p>

      <Suspense fallback={<p className="mt-8 text-sm text-neutral-500">Loading your session…</p>}>
        <Approval />
      </Suspense>
    </main>
  );
}

async function Approval() {
  const user = await getCurrentUser();

  return (
    <div className="mt-8">
      <p className="text-sm text-neutral-600">
        Signed in as <span className="font-medium text-neutral-900">{user.email ?? user.id}</span>
      </p>
      <LinkForm />
    </div>
  );
}
