import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyCommand } from "@/components/landing/copy-command";
import { btnSmall, eyebrow } from "@/components/landing/styles";
import { SKILLS, getSkill, type SkillBlock } from "../data";

export function generateStaticParams() {
  return SKILLS.filter((skill) => skill.available).map((skill) => ({ slug: skill.slug }));
}

/** Renders `code` spans inside plain sentences. */
function Rich({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <code
            key={i}
            className="border border-line bg-surface px-1 py-0.5 font-mono text-[0.85em] text-ink"
          >
            {part}
          </code>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function Block({ block }: { block: SkillBlock }) {
  if (block.kind === "prose") {
    return (
      <p className="text-sm leading-relaxed text-muted">
        <Rich text={block.text} />
      </p>
    );
  }

  if (block.kind === "list") {
    return (
      <ul className="flex flex-col gap-2.5">
        {block.items.map((item) => (
          <li key={item} className="flex gap-3 text-sm leading-relaxed text-muted">
            <span aria-hidden className="mt-2 size-1 shrink-0 bg-accent" />
            <span>
              <Rich text={item} />
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="overflow-x-auto border border-line">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-surface">
            {block.head.map((head) => (
              <th
                key={head}
                className="border-b border-line px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted"
              >
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row) => (
            <tr key={row[0]} className="border-b border-line last:border-0">
              {row.map((cell, i) => (
                <td
                  key={`${row[0]}-${i}`}
                  className={`px-4 py-2.5 text-sm ${i === 0 ? "text-ink" : "text-muted"}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function SkillPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const skill = getSkill(slug);

  if (!skill || !skill.available || !skill.sections || !skill.install || !skill.runSteps) {
    notFound();
  }

  return (
    <div className="landing min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-canvas/80 backdrop-blur-xl">
        <nav className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link href="/" className="font-display text-xl font-semibold tracking-tight text-ink">
            kivyr
          </Link>
          <div className="flex items-center gap-5">
            <Link href="/marketplace" className="text-sm text-muted transition-colors hover:text-ink">
              Marketplace
            </Link>
            <Link href="/quickstart" className="text-sm text-muted transition-colors hover:text-ink">
              Quickstart
            </Link>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-16">
        <Link
          href="/marketplace"
          className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted transition-colors hover:text-accent"
        >
          Marketplace
        </Link>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="border border-line bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
            {skill.tag}
          </span>
          <span className="border border-line bg-white px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink">
            Free
          </span>
          {skill.verified ? (
            <span className="inline-flex items-center gap-1 border border-accent/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
              <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M2.5 6.4 4.7 8.6 9.5 3.8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="square"
                />
              </svg>
              Verified by Kivyr
            </span>
          ) : null}
        </div>

        <h1 className="mt-6 max-w-2xl font-display text-[clamp(2rem,4.4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.03em]">
          {skill.name}
        </h1>

        <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted">{skill.summary}</p>

        <dl className="mt-10 grid grid-cols-3 gap-px border border-line bg-line">
          {skill.stats.map((stat) => (
            <div key={stat.label} className="bg-white p-4">
              <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                {stat.label}
              </dt>
              <dd className="mt-1 font-mono text-base text-ink">{stat.value}</dd>
            </div>
          ))}
        </dl>

        <section className="mt-14">
          <p className={eyebrow}>Install</p>

          <div className="mt-4 border border-line bg-white">
            <div className="flex items-center gap-2.5 py-2 pl-4 pr-2">
              <span className="font-mono text-xs text-muted">$</span>
              <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-ink sm:text-[13px]">
                {skill.install}
              </code>
              <CopyCommand text={skill.install} className={btnSmall} />
            </div>
          </div>

          <ol className="mt-6 border-t border-line">
            {skill.runSteps.map((step, i) => (
              <li key={step} className="flex gap-5 border-b border-line py-4">
                <span className="w-6 shrink-0 font-mono text-xs text-muted">0{i + 1}</span>
                <p className="text-sm leading-relaxed text-muted">
                  <Rich text={step} />
                </p>
              </li>
            ))}
          </ol>

          <p className="mt-5 border border-line bg-white p-4 text-sm leading-relaxed text-muted">
            Paper only. The skill never calls the live order tool, never changes your slippage, fees
            or guardrails, and stops when the session timer ends.
          </p>
        </section>

        <section className="mt-16">
          <p className={eyebrow}>The guide</p>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
            This is the exact instruction file your agent reads when it runs the skill.
          </p>

          <div className="mt-8 flex flex-col gap-10">
            {skill.sections.map((section) => (
              <div key={section.title}>
                <h2 className="font-display text-lg font-medium tracking-tight text-ink">
                  {section.title}
                </h2>
                <div className="mt-4 flex flex-col gap-4">
                  {section.blocks.map((block, i) => (
                    <Block key={i} block={block} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-16 border-t border-line pt-10">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <p className="font-display text-base font-medium tracking-tight">Ready to run it</p>
              <p className="mt-1 text-sm text-muted">
                Connect an agent to your desk first, then install the skill.
              </p>
            </div>
            <Link
              href="/quickstart"
              className="border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-white transition-colors hover:bg-ink/85"
            >
              Open quickstart
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
