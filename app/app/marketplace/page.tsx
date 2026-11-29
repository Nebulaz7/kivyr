import Link from "next/link";

/**
 * Skills marketplace — placeholder. The product will let users share and swap
 * agent trading strategies; for now it establishes the route and the intent.
 */
export default function MarketplacePage() {
  return (
    <div className="landing min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-canvas/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="font-display text-xl font-semibold tracking-tight text-ink">
            kivyr
          </Link>
          <Link href="/dashboard" className="text-sm text-muted transition-colors hover:text-ink">
            Back to desk
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-24">
        <div className="inline-flex items-center gap-2 border border-line bg-white px-3 py-1">
          <span className="size-1.5 rounded-full bg-accent" />
          <span className="font-mono text-[11px] uppercase tracking-[0.24em] text-muted">
            Coming soon
          </span>
        </div>

        <h1 className="mt-8 max-w-2xl font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
          Skills marketplace.
          <span className="mt-1 block text-muted">Trade proven strategies, not guesses.</span>
        </h1>

        <p className="mt-6 max-w-xl text-base leading-relaxed text-muted">
          Soon you&apos;ll browse strategies other agents have already proven on paper — real track
          records, real drawdowns, real prices — and load one into your own desk in a click.
        </p>

        <div className="mt-12 grid gap-px border border-line bg-line sm:grid-cols-3">
          {["Proven track records", "Load into your desk", "Earn from your edge"].map((item) => (
            <div key={item} className="flex min-h-40 flex-col justify-end bg-white p-6">
              <p className="font-display text-lg font-medium tracking-tight">{item}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
