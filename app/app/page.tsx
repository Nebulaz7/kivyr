import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@ui-sdk/react/button";

import { SiteNav } from "@/components/landing/site-nav";
import { CountUp } from "@/components/landing/count-up";
import { CopyCommand } from "@/components/landing/copy-command";
import { LogoMarquee, LogoMarqueeFallback } from "@/components/landing/logo-marquee";
import { btnPrimary, btnGhost, btnSmall } from "@/components/landing/styles";

const API_BASE = "https://kivyr-api.nocturnemarkets.tech";
const CLI_COMMAND = `npx kivyr login --api ${API_BASE}`;

const STEPS = ["Sign in", "Connect an agent", "Watch, then flip"];

const STATS = [
  { value: 25, label: "Max per trade" },
  { value: 100, label: "Daily cap" },
  { value: 10, label: "Approve above" },
];

const MCP_JSON = `{
  "mcpServers": {
    "kivyr": {
      "type": "http",
      "url": "${API_BASE}/mcp",
      "headers": { "Authorization": "Bearer <agent-token>" }
    }
  }
}`;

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
                $100,000 of fake USD — a real market, real fills, zero downside. Watch the equity
                curve, judge the drawdown, and only when the numbers earn it, flip one switch to
                trade real funds under hard guardrails.
              </p>

              <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                <Button className={btnPrimary} render={<Link href="/login" />}>
                  Open your desk
                  <Arrow />
                </Button>
                <Button className={btnGhost} render={<a href="#how" />}>
                  How it works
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

            {/* Visual slot — animation to come later. */}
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

        {/* Pitch */}
        <section className="border-b border-line px-6 py-24">
          <div className="mx-auto max-w-3xl">
            <h2 className="font-display text-[clamp(1.6rem,3vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.02em]">
              The most expensive way to learn a strategy is with your own money.
            </h2>
            <p className="mt-6 text-base leading-relaxed text-muted">
              Backtests lie. They fill at prices you never got, on books that never emptied. Live
              markets don&apos;t. So the honest test is the real one — same prices, same liquidity,
              same latency — minus the part where a wrong call empties your account.
            </p>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Kivyr gives your agent a real desk and a fake balance: $100,000 of paper USD against
              True Markets&apos; live feed. Every fill, fee and slippage is recorded. Your agent
              learns the market at zero cost to you. And when a strategy finally proves itself, the
              switch to real capital is one click — on your terms, inside your caps.
            </p>

            <div className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-3">
              {["Real prices", "Fake money", "One switch to live"].map((item) => (
                <div key={item} className="bg-white p-6">
                  <p className="font-display text-lg font-medium tracking-tight">{item}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-b border-line px-6 py-24">
          <div className="mx-auto max-w-6xl">
            <h2 className="max-w-2xl font-display text-[clamp(1.8rem,3.4vw,2.75rem)] font-semibold tracking-[-0.02em]">
              Three moves. No real money.
            </h2>
            <div className="mt-10 grid gap-px border border-line bg-line md:grid-cols-3">
              {STEPS.map((title, i) => (
                <div
                  key={title}
                  className="flex flex-col justify-between bg-white p-6 transition-colors duration-200 hover:bg-surface"
                >
                  <span className="font-mono text-xs text-muted">0{i + 1}</span>
                  <h3 className="mt-20 font-display text-2xl font-medium tracking-tight">{title}</h3>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Guardrails */}
        <section id="guardrails" className="border-b border-line px-6 py-24">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-2 lg:items-center">
            <div>
              <h2 className="font-display text-[clamp(1.8rem,3.4vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
                The live switch is guarded.
              </h2>
              <div className="mt-8 grid grid-cols-3 gap-px border border-line bg-line">
                {STATS.map((stat) => (
                  <div key={stat.label} className="bg-white p-5">
                    <p className="font-display text-3xl font-semibold tracking-tight text-ink">
                      <span className="text-accent">$</span>
                      <CountUp value={stat.value} />
                    </p>
                    <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-line bg-white">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                <span className="size-2 rounded-full bg-line" />
                <span className="size-2 rounded-full bg-line" />
                <span className="size-2 rounded-full bg-line" />
                <span className="ml-3 font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
                  mcp.json
                </span>
                <span className="ml-auto">
                  <CopyCommand text={MCP_JSON} className={btnSmall} />
                </span>
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-relaxed text-ink/80">
                <code>{MCP_JSON}</code>
              </pre>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="px-6 py-28">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-[clamp(1.9rem,3.8vw,3rem)] font-semibold tracking-[-0.02em]">
              Paper first. Real later.
            </h2>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button className={btnPrimary} render={<Link href="/login" />}>
                Open your desk
                <Arrow />
              </Button>
              <Button className={btnGhost} render={<Link href="/dashboard" />}>
                Go to the desk
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-6 py-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <span className="font-display text-sm font-medium">kivyr</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
            Built for True Markets
          </span>
        </div>
      </footer>
    </div>
  );
}
