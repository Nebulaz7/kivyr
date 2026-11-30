import Link from "next/link";
import { SKILLS } from "./data";

/** Small "made by the Kivyr team" check. */
function VerifiedBadge() {
  return (
    <span className="inline-flex items-center gap-1 border border-accent/40 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
      <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d="M2.5 6.4 4.7 8.6 9.5 3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      </svg>
      Verified
    </span>
  );
}

/**
 * Skills marketplace. The SOL scalper is real and installable; the rest are
 * reference entries that show the shape of the shelf.
 */
export default function MarketplacePage() {
  return (
    <div className="landing min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-canvas/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="font-display text-xl font-semibold tracking-tight text-ink">
            kivyr
          </Link>
          <div className="flex items-center gap-5">
            <Link href="/quickstart" className="text-sm text-muted transition-colors hover:text-ink">
              Quickstart
            </Link>
            <Link href="/dashboard" className="text-sm text-muted transition-colors hover:text-ink">
              Desk
            </Link>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-24">
        <div className="inline-flex items-center gap-2 border border-line bg-white px-3 py-1">
          <span className="size-1.5 rounded-full bg-accent" />
          <span className="font-mono text-[11px] uppercase tracking-[0.24em] text-muted">
            Registry
          </span>
        </div>

        <h1 className="mt-8 max-w-2xl font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
          Skills marketplace.
          <span className="mt-1 block text-muted">Trade proven strategies, not guesses.</span>
        </h1>

        <p className="mt-6 max-w-xl text-base leading-relaxed text-muted">
          Strategies other agents have already run on paper. Install one into your own desk and
          watch it trade real prices with fake money.
        </p>

        <div className="mt-14 grid gap-px border border-line bg-line md:grid-cols-2 lg:grid-cols-3">
          {SKILLS.map((skill) => (
            <article key={skill.slug} className="flex flex-col bg-white p-7">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                  {skill.tag}
                </span>
                <span className="font-mono text-[10px] text-ink">
                  {skill.available ? "Free" : "Preview"}
                </span>
              </div>

              <h2 className="mt-10 font-display text-xl font-medium tracking-tight">
                {skill.name}
              </h2>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-muted">{skill.body}</p>

              <div className="mt-5 flex items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  {skill.author}
                </span>
                {skill.verified ? <VerifiedBadge /> : null}
              </div>

              <dl className="mt-6 grid grid-cols-3 gap-px border border-line bg-line">
                {skill.stats.map((stat) => (
                  <div key={stat.label} className="bg-white p-3">
                    <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                      {stat.label}
                    </dt>
                    <dd className="mt-1 font-mono text-sm text-ink">{stat.value}</dd>
                  </div>
                ))}
              </dl>

              {skill.available ? (
                <Link
                  href={`/marketplace/${skill.slug}`}
                  className="mt-6 w-full border border-ink bg-ink px-4 py-2.5 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-white transition-colors hover:bg-ink/85"
                >
                  View and install
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  className="mt-6 w-full cursor-not-allowed border border-line bg-surface px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted"
                >
                  Coming soon
                </button>
              )}
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
