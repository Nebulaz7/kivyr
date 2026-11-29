/** Shared dark-theme primitives for the signed-in app. No shadow, no glow. */

export const btnPrimary =
  "inline-flex items-center justify-center rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-inverse transition-colors hover:bg-neutral-800 disabled:opacity-50";

export const btnGhost =
  "inline-flex items-center justify-center rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-50";

export const inputClass =
  "rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 font-mono text-sm text-neutral-900 outline-none transition-colors placeholder:text-neutral-500 focus:border-neutral-500";

export function PageHeader({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex h-14 items-center justify-between border-b border-neutral-200 px-6">
      <h1 className="text-sm font-medium text-neutral-900">{title}</h1>
      {children}
    </header>
  );
}

export function Card({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-neutral-200 p-4 ${className}`}>
      {title ? (
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-neutral-900">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}
