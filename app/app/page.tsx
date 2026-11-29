import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@ui-sdk/react/button";

import { SiteNav } from "@/components/landing/site-nav";
import { CopyCommand } from "@/components/landing/copy-command";
import { LogoMarquee, LogoMarqueeFallback } from "@/components/landing/logo-marquee";
import { Reveal } from "@/components/landing/reveal";
import { btnPrimary, btnGhost, btnOutlineDark, btnSmall } from "@/components/landing/styles";

const API_BASE = "https://kivyr-api.nocturnemarkets.tech";
const CLI_COMMAND = `npx kivyr login --api ${API_BASE}`;
const AGENT_GUIDE = "https://github.com/Nebulaz7/kivyr/blob/main/KIVYR_AGENT_GUIDE.md";

const STEPS = [
  {
    title: "Sign in",
    body: "One email code, no password. Your paper desk and $100,000 of fake USD are created the moment you land.",
  },
  {
    title: "Connect an agent",
    body: "Run the login command in your terminal, approve the code in the browser, then drop the agent token into your MCP config.",
  },
  {
    title: "Watch, then flip",
    body: "Your agent trades real prices with fake money. Judge the equity curve and drawdown, then enable live trading under your caps.",
  },
];

const FAQS = [
  {
    q: "Do I need real money to start?",
    a: "No. Every account starts with $100,000 of paper USD. You can run strategies for as long as you like and never deposit a cent.",
  },
  {
    q: "Which agents work with Kivyr?",
    a: "Any agent that can speak MCP over HTTP. Point it at the Kivyr endpoint with your agent token and it gets the same tools a human desk would.",
  },
  {
    q: "Where do the prices come from?",
    a: "True Markets live market data. Fills, fees and slippage are computed against the same feed you would trade live.",
  },
  {
    q: "Can my agent change my limits?",
    a: "Never. Agents can place and close paper positions. Guardrails, slippage and fees are only writable by you in the browser.",
  },
  {
    q: "What happens when I go live?",
    a: "The same setup routes to True Markets Gateway with real funds. Orders above your approval threshold wait for you, and every order is checked against your per trade and daily caps.",
  },
  {
    q: "Is this financial advice?",
    a: "No. Kivyr is a testing desk. A good paper record is evidence, not a promise, and live markets can still surprise you.",
  },
];

function Arrow() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

export default function Home() {
  return (
    <div className="landing relative min-h-screen overflow-x-hidden bg-canvas text-ink">
      <SiteNav />

      <main>
        {/* Hero */}
        <section className="border-b border-line px-6 py-20 sm:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="rise">
              <h1 className="font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
                Paper trade with your agent.
                <span className="mt-1 block text-muted">Go live when it works.</span>
              </h1>

              <p className="mt-6 max-w-lg text-base leading-relaxed text-muted">
                Your agent has ideas. Proving them shouldn&apos;t cost real money. Kivyr points any
                MCP-capable agent at <span className="text-ink">live True Markets prices</span> and
                $100,000 of fake USD. Real market, real fills, zero downside. Watch the equity
                curve, judge the drawdown, and only when the numbers earn it, flip one switch to
                trade real funds under hard guardrails.
              </p>

              <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                <Button className={btnPrimary} render={<Link href="/login" />}>
                  Open your desk
                  <Arrow />
                </Button>
                <Button className={btnGhost} render={<Link href="/quickstart" />}>
                  Quickstart
                </Button>
              </div>

              <div className="mt-6 w-full max-w-md border border-line bg-white">
                <div className="flex items-center gap-2.5 py-1.5 pl-3 pr-1.5">
                  <span className="font-mono text-xs text-muted">$</span>
                  <code className="flex-1 truncate text-left font-mono text-xs text-ink sm:text-[13px]">
                    {CLI_COMMAND}
                  </code>
                  <CopyCommand text={CLI_COMMAND} className={btnSmall} />
                </div>
              </div>
            </div>

            {/* Visual slot. Animation comes later. */}
            <div className="hidden lg:block">
              <div className="aspect-square w-full border border-line bg-surface" aria-hidden />
            </div>
          </div>

          <div className="mx-auto mt-16 max-w-6xl border-t border-line pt-10">
            <Suspense fallback={<LogoMarqueeFallback />}>
              <LogoMarquee />
            </Suspense>
          </div>
        </section>

        {/* Pitch, dark */}
        <section className="bg-[#0b0d10] px-6 py-28 text-white">
          <div className="mx-auto max-w-3xl">
            <Reveal>
              <h2 className="font-display text-[clamp(1.7rem,3.2vw,2.7rem)] font-semibold leading-[1.1] tracking-[-0.02em]">
                The most expensive way to learn a strategy is with your own money.
              </h2>
            </Reveal>

            <Reveal delay={80}>
              <p className="mt-7 text-base leading-relaxed text-white/70">
                Backtests lie. They fill at prices you never got, on books that never emptied. Live
                markets don&apos;t. So the honest test is the real one. Same prices, same liquidity,
                same latency. Minus the part where a wrong call empties your account.
              </p>
            </Reveal>

            <Reveal delay={160}>
              <p className="mt-5 text-base leading-relaxed text-white/70">
                Kivyr gives your agent a real desk and a fake balance: $100,000 of paper USD against
                True Markets&apos; live feed. Every fill, fee and slippage is recorded. Your agent
                learns the market at zero cost to you. And when a strategy finally proves itself,
                the switch to real capital is one click, on your terms, inside your caps.
              </p>
            </Reveal>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-b border-line px-6 py-24">
          <div className="mx-auto max-w-6xl">
            <Reveal>
              <h2 className="max-w-2xl font-display text-[clamp(1.8rem,3.4vw,2.75rem)] font-semibold tracking-[-0.02em]">
                Three moves. No real money.
              </h2>
            </Reveal>

            <div className="mt-10 grid gap-px border border-line bg-line md:grid-cols-3">
              {STEPS.map((step, i) => (
                <div
                  key={step.title}
                  className="group flex flex-col bg-white p-7 transition-colors duration-200 hover:bg-surface"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  <span className="font-mono text-xs text-muted">0{i + 1}</span>
                  <h3 className="mt-14 font-display text-2xl font-medium tracking-tight">
                    {step.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-b border-line px-6 py-24">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.8fr_1.2fr]">
            <Reveal>
              <h2 className="font-display text-[clamp(1.8rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
                Questions, answered.
              </h2>
            </Reveal>

            <div className="border-t border-line">
              {FAQS.map((item, i) => (
                <Reveal key={item.q} delay={i * 40}>
                  <details className="group border-b border-line py-5">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-6">
                      <span className="font-display text-base font-medium tracking-tight text-ink">
                        {item.q}
                      </span>
                      <span
                        aria-hidden
                        className="shrink-0 font-mono text-lg leading-none text-muted transition-transform duration-200 group-open:rotate-45"
                      >
                        +
                      </span>
                    </summary>
                    <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">{item.a}</p>
                  </details>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA, dark */}
        <section className="bg-[#0b0d10] px-6 py-28 text-white">
          <div className="mx-auto max-w-2xl text-center">
            <Reveal>
              <h2 className="font-display text-[clamp(1.9rem,3.8vw,3rem)] font-semibold tracking-[-0.02em]">
                Paper first. Real later.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button className={btnPrimary} render={<Link href="/dashboard" />}>
                  Go to desk
                  <Arrow />
                </Button>
                <Button className={btnOutlineDark} render={<Link href="/quickstart" />}>
                  Connect your agent
                </Button>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-6 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <span className="font-display text-sm font-medium">kivyr</span>
          <div className="flex items-center gap-6">
            <Link href="/quickstart" className="text-sm text-muted transition-colors hover:text-ink">
              Quickstart
            </Link>
            <Link href="/marketplace" className="text-sm text-muted transition-colors hover:text-ink">
              Marketplace
            </Link>
            <a
              href={AGENT_GUIDE}
              className="text-sm text-muted transition-colors hover:text-ink"
              target="_blank"
              rel="noreferrer noopener"
            >
              Agent guide
            </a>
          </div>
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
            Built for True Markets
          </span>
        </div>
      </footer>
    </div>
  );
}
