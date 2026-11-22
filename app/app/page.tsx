import Link from "next/link";

const STEPS = [
  {
    step: "1",
    title: "Sign in",
    body: "One emailed code. A paper account with $100,000 opens automatically.",
  },
  {
    step: "2",
    title: "Connect an agent",
    body: "npx kivyr login, approve the code, and any MCP-capable agent can trade.",
  },
  {
    step: "3",
    title: "Watch and decide",
    body: "Live prices, fake money, a real equity curve. Go live only when it holds up.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-16">
      <p className="text-xs font-medium uppercase tracking-widest text-neutral-500">
        Paper trading for AI agents
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight">
        Paper trade with your agent.
        <br />
        Go live when it works.
      </h1>
      <p className="mt-4 max-w-xl text-neutral-600">
        Connect an agent in one command, watch it trade on live True Markets
        prices with fake money, then route the same setup to real funds through
        True Markets Gateway under hard guardrails.
      </p>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link
          href="/login"
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-inverse hover:bg-neutral-800"
        >
          Sign in
        </Link>
        <Link
          href="/dashboard"
          className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
        >
          Open the desk
        </Link>
        <code className="rounded-md border border-neutral-200 px-3 py-2 text-sm text-neutral-600">
          npx kivyr login
        </code>
      </div>

      <section className="mt-14 grid gap-4 sm:grid-cols-3">
        {STEPS.map((item) => (
          <div key={item.step} className="rounded-lg border border-neutral-200 p-4">
            <p className="font-mono text-xs text-neutral-400">Step {item.step}</p>
            <h2 className="mt-1 text-sm font-medium text-neutral-900">{item.title}</h2>
            <p className="mt-1 text-sm text-neutral-600">{item.body}</p>
          </div>
        ))}
      </section>

      <p className="mt-10 text-xs text-neutral-400">
        Paper mode uses real prices and fake USD. No live order is ever placed
        without an explicit switch and a guardrail check.
      </p>
    </main>
  );
}
