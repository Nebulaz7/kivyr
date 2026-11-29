/** Loading placeholders that mirror the desk layout. */
export function DashboardSkeleton() {
  return (
    <main className="flex-1">
      <header className="flex h-14 items-center justify-between border-b border-neutral-200 px-6">
        <div className="h-4 w-28 animate-pulse rounded bg-neutral-100" />
        <div className="h-6 w-32 animate-pulse rounded bg-neutral-100" />
      </header>

      <div className="space-y-4 p-6">
        <div className="rounded-lg border border-neutral-200 p-6">
          <div className="h-3 w-16 animate-pulse rounded bg-neutral-100" />
          <div className="mt-4 h-12 w-64 animate-pulse rounded bg-neutral-100" />
          <div className="mt-4 h-4 w-40 animate-pulse rounded bg-neutral-100" />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-neutral-200 p-3">
              <div className="h-3 w-16 animate-pulse rounded bg-neutral-100" />
              <div className="mt-3 h-5 w-24 animate-pulse rounded bg-neutral-100" />
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-neutral-200 p-4">
          <div className="mb-3 flex gap-1 border-b border-neutral-200 pb-3">
            <div className="h-7 w-20 animate-pulse rounded bg-neutral-100" />
            <div className="h-7 w-24 animate-pulse rounded bg-neutral-100" />
          </div>
          <div className="h-[340px] w-full animate-pulse rounded bg-neutral-100" />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="rounded-lg border border-neutral-200 p-4">
              <div className="h-4 w-20 animate-pulse rounded bg-neutral-100" />
              <div className="mt-4 space-y-3">
                {Array.from({ length: 4 }).map((__, j) => (
                  <div key={j} className="h-4 w-full animate-pulse rounded bg-neutral-100" />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
