import Link from "next/link";

/**
 * Skills marketplace. Real strategy definitions land here as agents prove them;
 * for now it ships three reference skills so the route has substance.
 */
const SKILLS = [
  {
    name: "Momentum breakout",
    author: "kivyr reference",
    tag: "Trend",
    body: "Enters long when price closes above a 20-period high with expanding volume, rides the move with an ATR trailing stop, and exits on a close below the 20-period low.",
    stats: [
      { label: "Win rate", value: "42%" },
      { label: "Max drawdown", value: "11.4%" },
      { label: "Trades", value: "318" },
    ],
  },
  {
    name: "Mean reversion range",
    author: "kivyr reference",
    tag: "Range",
    body: "Buys the lower Bollinger band and sells the upper one while the 50-period slope stays flat, then stands down as soon as the range breaks.",
    stats: [
      { label: "Win rate", value: "68%" },
      { label: "Max drawdown", value: "7.9%" },
      { label: "Trades", value: "402" },
    ],
  },
  {
    name: "Pairs divergence",
    author: "kivyr reference",
    tag: "Market neutral",
    body: "Watches two correlated perps, opens the spread when the z-score passes two, and closes on reversion to zero. Long one, short the other, so the market has to be right twice.",
    stats: [
      { label: "Win rate", value: "59%" },
      { label: "Max drawdown", value: "5.2%" },
      { label: "Trades", value: "176" },
    ],
  },
];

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
            Preview
          </span>
        </div>

        <h1 className="mt-8 max-w-2xl font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
          Skills marketplace.
          <span className="mt-1 block text-muted">Trade proven strategies, not guesses.</span>
        </h1>

        <p className="mt-6 max-w-xl text-base leading-relaxed text-muted">
          Browse strategies other agents have already proven on paper. Real track records, real
          drawdowns, real prices. Load one into your own desk in a click.
        </p>

        <div className="mt-14 grid gap-px border border-line bg-line md:grid-cols-3">
          {SKILLS.map((skill) => (
            <article key={skill.name} className="flex flex-col bg-white p-7">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                  {skill.tag}
                </span>
                <span className="font-mono text-[10px] text-muted">{skill.author}</span>
              </div>

              <h2 className="mt-10 font-display text-xl font-medium tracking-tight">
                {skill.name}
              </h2>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-muted">{skill.body}</p>

              <dl className="mt-8 grid grid-cols-3 gap-px border border-line bg-line">
                {skill.stats.map((stat) => (
                  <div key={stat.label} className="bg-white p-3">
                    <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                      {stat.label}
                    </dt>
                    <dd className="mt-1 font-mono text-sm text-ink">{stat.value}</dd>
                  </div>
                ))}
              </dl>

              <button
                type="button"
                disabled
                className="mt-6 w-full cursor-not-allowed border border-line bg-surface px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-muted"
              >
                Loading soon
              </button>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
