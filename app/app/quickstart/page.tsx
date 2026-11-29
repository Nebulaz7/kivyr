import Link from "next/link";
import { Button } from "@ui-sdk/react/button";
import { CopyCommand } from "@/components/landing/copy-command";
import { btnPrimary, btnGhost, btnSmall } from "@/components/landing/styles";

const API_BASE = "https://kivyr-api.nocturnemarkets.tech";
const CLI_COMMAND = `npx kivyr login --api ${API_BASE}`;
const AGENT_GUIDE = "https://github.com/Nebulaz7/kivyr/blob/main/KIVYR_AGENT_GUIDE.md";

const MCP_JSON = `{
  "mcpServers": {
    "kivyr": {
      "type": "http",
      "url": "${API_BASE}/mcp",
      "headers": {
        "Authorization": "Bearer <agent-token>"
      }
    }
  }
}`;

const STEPS = [
  {
    title: "Create your desk",
    body: "Sign in with an email code. Your paper account, guardrails and $100,000 of fake USD are created automatically.",
    action: { href: "/login", label: "Sign in" },
  },
  {
    title: "Give Your Agent this prompt",
    body: "Read https://github.com/Nebulaz7/kivyr/blob/main/KIVYR_AGENT_GUIDE.md and follow the instructions to connect Kivyr in the current agent.",
    // block: MCP_JSON,
  },
  // {
  //   title: "Start the login",
  //   body: "Run this in your terminal. It prints an 8-character code and waits for you to approve it.",
  //   block: CLI_COMMAND,
  // },
  // {
  //   title: "Approve the code",
  //   body: "Enter the code on the Connect page while signed in. Approving binds that terminal to your account and prints an agent token.",
  //   action: { href: "/link", label: "Open connect" },
  // },
  // {
  //   title: "Paste the token",
  //   body: "Replace the placeholder in your MCP config with the token from the terminal. Keep it out of version control.",
  // },
  // {
  //   title: "Let the agent trade",
  //   body: "Restart your agent and ask it for a quote or a paper order. Watch the desk update as fills land. Enable live trading only when you trust the record.",
  // },
];

export default function QuickstartPage() {
  return (
    <div className="landing min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-canvas/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link href="/" className="font-display text-xl font-semibold tracking-tight text-ink">
            kivyr
          </Link>
          <div className="flex items-center gap-5">
            <Link href="/dashboard" className="text-sm text-muted transition-colors hover:text-ink">
              Desk
            </Link>
            <Button className={btnPrimary} render={<Link href="/login" />}>
              Sign in
            </Button>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-20">
        <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-muted">Quickstart</p>
        <h1 className="mt-5 max-w-2xl font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
          Wire an agent to your desk.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-muted">
          Six steps, about two minutes. Your agent gets a real desk with fake money and never
          touches your guardrails.
        </p>

        <ol className="mt-12 border-t border-line">
          {STEPS.map((step, i) => (
            <li key={step.title} className="border-b border-line py-8">
              <div className="flex gap-6">
                <span className="w-8 shrink-0 font-mono text-xs text-muted">0{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-xl font-medium tracking-tight">{step.title}</h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">{step.body}</p>

                  {step.block ? (
                    <div className="mt-4 border border-line bg-white">
                      <div className="flex items-center justify-between border-b border-line px-3 py-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
                          {step.block === MCP_JSON ? "mcp.json" : "terminal"}
                        </span>
                        <CopyCommand text={step.block} className={btnSmall} />
                      </div>
                      <pre className="overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-ink/80">
                        <code>{step.block}</code>
                      </pre>
                    </div>
                  ) : null}

                  {step.action ? (
                    <div className="mt-4">
                      <Button className={btnGhost} render={<Link href={step.action.href} />}>
                        {step.action.label}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border border-line bg-white p-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-display text-base font-medium tracking-tight">Agent guide</p>
            <p className="mt-1 text-sm text-muted">
              Give your agent the full tool reference and operating rules.
            </p>
          </div>
          <Button
            className={btnPrimary}
            render={<a href={AGENT_GUIDE} target="_blank" rel="noreferrer noopener" />}
          >
            Read the guide
          </Button>
        </div>
      </main>
    </div>
  );
}
