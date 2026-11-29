import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { LinkForm } from "./form";
import { Card, PageHeader } from "@/components/dashboard/ui";

/**
 * Device-login approval, the browser half of `npx kivyr login`.
 *
 * The session read is inside <Suspense> because Cache Components treats reading
 * cookies during prerender as a build error. Same rule the dashboard follows.
 */
export default function LinkPage() {
  return (
    <main className="flex-1">
      <PageHeader title="Connect" />
      <div className="mx-auto w-full max-w-md p-6">
        <Card title="Agent code">
          <Suspense fallback={<Skeleton />}>
            <Approval />
          </Suspense>
        </Card>
      </div>
    </main>
  );
}

async function Approval() {
  await getCurrentUser();
  return <LinkForm />;
}

function Skeleton() {
  return (
    <div className="space-y-3">
      <div className="h-4 w-24 animate-pulse rounded bg-neutral-100" />
      <div className="h-11 w-full animate-pulse rounded bg-neutral-100" />
      <div className="h-9 w-full animate-pulse rounded bg-neutral-100" />
    </div>
  );
}
