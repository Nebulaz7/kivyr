import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@ui-sdk/react/button";

import { SiteNav } from "@/components/landing/site-nav";
import { HeroVisual } from "@/components/landing/hero-visual";
import { SpotlightCard } from "@/components/landing/spotlight-card";
import { CountUp } from "@/components/landing/count-up";
import { CopyCommand } from "@/components/landing/copy-command";
import { KMark } from "@/components/landing/brand";
import { LogoMarquee, LogoMarqueeFallback } from "@/components/landing/logo-marquee";
import { btnPrimary, btnGhost, btnSmall, eyebrow } from "@/components/landing/styles";

const API_BASE = "https://kivyr-api.nocturnemarkets.tech";
const CLI_COMMAND = `npx kivyr login --api ${API_BASE}`;

const STEPS = [
  {
    n: "01",
    title: "Sign in",
    body: "One emailed code opens a paper account with $100,000 of fake USD. No card, no wallet, no KYC.",
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="m4 7 7.2 5.2a1.4 1.4 0 0 0 1.6 0L20 7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    n: "02",
    title: "Connect an agent",
    body: "Run npx kivyr login, approve the code, and any MCP-capable agent trades against real True Markets prices.",
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="2.5" y="3.5" width="19" height="17" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="m6 9 2.5 2.5L6 14M12.5 14H17" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    n: "03",
    title: "Watch, then flip",
    body: "Equity, positions, trade log, win rate, drawdown. Go live only when the numbers hold up.",
    icon: (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M4 19V5M4 19h16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="m7 14 3.5-4 3 2.5L20 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="20" cy="6" r="1.4" fill="currentColor" />
      </svg>
    ),
  },
];

const STATS = [
  { value: 25, label: "Max per trade", note: "USD" },
  { value: 100, label: "Daily cap", note: "USD" },
  { value: 10, label: "Approve above", note: "USD" },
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
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className="transition-transform duration-300 group-hover:translate-x-0.5"
    >
      <path
        d="M5 12h14M13 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Home() {
  return (
    <div className="landing relative min-h-screen overflow-x-hidden bg-canvas text-ink">
      <SiteNav />

      <main>
        {/* ---------------------------------------------------------------- Hero */}
        <section className="relative isolate overflow-hidden px-6 pb-20 pt-20 sm:pt-28">
          <div className="pointer-events-none absolute inset-0 -z-10 flex items-start justify-center">
            <HeroVisual className="h-[860px] w-[860px] max-w-none opacity-70 sm:opacity-100" />
          </div>

          <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
            <span className="rise inline-flex items-center gap-2 rounded-full border border-line bg-surface/60 px-3 py-1 backdrop-blur">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-beacon rounded-full bg-accent" />
                <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
              </span>
              <span className={`${eyebrow} text-ink/80`}>Paper trading for AI agents</span>
            </span>

            <h1
              className="rise mt-8 font-display text-[clamp(2.6rem,7.5vw,5.25rem)] font-semibold leading-[0.94] tracking-[-0.03em]"
              style={{ animationDelay: "80ms" }}
            >
              Paper trade with your agent.
              <span className="mt-1 block bg-linear-to-b from-ink to-ink/45 bg-clip-text text-transparent">
                Go live when it works.
              </span>
            </h1>

            <p
              className="rise mt-7 max-w-xl text-base leading-relaxed text-muted sm:text-lg"
              style={{ animationDelay: "160ms" }}
            >
              Point any MCP-capable agent at real True Markets prices with $100,000 of fake USD.
              Watch the equity curve. Flip one switch to route the same setup to real money —
              inside hard guardrails.
            </p>

            <div
              className="rise mt-9 flex flex-col items-center gap-3 sm:flex-row"
              style={{ animationDelay: "240ms" }}
            >
              <Button className={btnPrimary} render={<Link href="/login" />}>
                Open your desk
                <Arrow />
              </Button>
              <Button className={btnGhost} render={<a href="#how" />}>
                See how it works
              </Button>
            </div>

            <div className="rise mt-9 w-full max-w-md" style={{ animationDelay: "320ms" }}>
              <div className="flex items-center gap-2.5 rounded-full border border-line bg-surface/70 py-1.5 pl-4 pr-1.5 backdrop-blur">
                <span className="font-mono text-xs text-muted">$</span>
                <code className="flex-1 truncate text-left font-mono text-xs text-ink/90 sm:text-[13px]">
                  {CLI_COMMAND}
                </code>
                <CopyCommand text={CLI_COMMAND} className={btnSmall} />
              </div>
            </div>
          </div>

          <div className="mx-auto mt-20 max-w-5xl">
            <Suspense fallback={<LogoMarqueeFallback />}>
              <LogoMarquee />
            </Suspense>
          </div>
        </section>

        {/* ------------------------------------------------------------ How it works */}
        <section id="how" className="border-t border-line px-6 py-24">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className={eyebrow}>02 — How it works</p>
                <h2 className="mt-4 max-w-xl font-display text-4xl font-semibold tracking-[-0.02em] sm:text-5xl">
                  Three moves. <span className="text-muted">No real money.</span>
                </h2>
              </div>
              <p className="max-w-xs text-sm leading-relaxed text-muted">
                From zero to a live agent trade in minutes — and a paper record to judge it on
                before a cent is at risk.
              </p>
            </div>

            <div className="mt-14 grid gap-5 md:grid-cols-3">
              {STEPS.map((step) => (
                <SpotlightCard
                  key={step.n}
                  className="group flex flex-col rounded-2xl border border-line bg-surface/60 p-6 transition-colors duration-300 hover:border-muted/40"
                >
                  <div className="flex items-start justify-between">
                    <span className="font-mono text-xs text-muted">{step.n}</span>
                    <span className="text-accent/70 transition-colors duration-300 group-hover:text-accent">
                      {step.icon}
                    </span>
                  </div>
                  <h3 className="mt-12 font-display text-xl font-medium">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{step.body}</p>
                </SpotlightCard>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------- Guardrails */}
        <section id="guardrails" className="border-t border-line px-6 py-24">
          <div className="mx-auto grid max-w-6xl gap-14 lg:grid-cols-2 lg:items-center">
            <div>
              <p className={eyebrow}>03 — Guardrails</p>
              <h2 className="mt-4 font-display text-4xl font-semibold leading-[1.05] tracking-[-0.02em] sm:text-5xl">
                The live switch is the only way to lose money.
                <span className="text-muted"> It’s guarded.</span>
              </h2>
              <p className="mt-5 max-w-lg text-sm leading-relaxed text-muted sm:text-base">
                Live trading is spot-only and off by default. Every order checks a hard cap
                before it leaves the machine, and nothing an agent can call is able to raise it.
              </p>

              <div className="mt-10 grid grid-cols-3 gap-4 border-t border-line pt-8">
                {STATS.map((stat) => (
                  <div key={stat.label}>
                    <p className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                      <span className="text-accent">$</span>
                      <CountUp value={stat.value} />
                    </p>
                    <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative rounded-2xl border border-line bg-surface/80 shadow-[0_40px_120px_-45px_rgba(131,110,249,0.4)]">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                <span className="size-2.5 rounded-full bg-line" />
                <span className="size-2.5 rounded-full bg-line" />
                <span className="size-2.5 rounded-full bg-line" />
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
              <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-muted">
                <code className="text-ink/80">npx kivyr login</code> prints this block with your
                token filled in.
                <span className="mt-1 block">No tool can change slippage, fees, or the caps.</span>
              </p>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------------- Final CTA */}
        <section className="relative overflow-hidden border-t border-line px-6 py-28">
          <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_120%_at_50%_0%,rgba(131,110,249,0.14),transparent_70%)]" />
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-semibold tracking-[-0.02em] sm:text-5xl">
              Paper first. Real later.
            </h2>
            <p className="mt-4 text-muted">
              Open a desk, connect your agent, and let it earn the switch.
            </p>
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

      {/* ------------------------------------------------------------------ Footer */}
      <footer className="border-t border-line px-6 py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-accent">
              <KMark className="size-5" />
            </span>
            <span className="font-display text-sm font-medium">kivyr</span>
            <span className="text-xs text-muted">— built for True Markets</span>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-muted">
            Paper mode uses real prices and fake USD. Live trading is spot-only, off by default,
            and capped by guardrails.
          </p>
        </div>
      </footer>
    </div>
  );
}
