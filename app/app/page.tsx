import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-16">
      <p className="text-xs font-medium uppercase tracking-widest text-neutral-500">
        Paper trading for AI agents
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight">
        Paper trade with your agent.
        <br />
        Go live when it works.
      </h1>
      <p className="mt-4 max-w-xl text-neutral-600">
        Connect an agent in one command, watch it trade on live prices with fake
        money, then switch the same setup to real funds through True Markets
        Gateway when the numbers hold up.
      </p>
      <div className="mt-8 flex items-center gap-3">
        <Link
          href="/login"
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </Link>
        <code className="rounded-md border border-neutral-200 px-3 py-2 text-sm text-neutral-600">
          npx kivyr login
        </code>
      </div>
    </main>
  );
}
