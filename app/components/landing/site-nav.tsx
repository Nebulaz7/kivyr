import Link from "next/link";
import { Button } from "@ui-sdk/react/button";
import { KMark } from "./brand";
import { btnPrimary } from "./styles";

/** Sticky top bar: wordmark, in-page anchors, and the desk CTA. */
export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-line/70 bg-canvas/70 backdrop-blur-xl">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="flex items-center gap-2 text-ink transition-opacity hover:opacity-80">
          <span className="text-accent">
            <KMark className="size-7" />
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">kivyr</span>
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          <a href="#how" className="text-sm text-muted transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#guardrails" className="text-sm text-muted transition-colors hover:text-ink">
            Guardrails
          </a>
        </div>

        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="hidden text-sm text-muted transition-colors hover:text-ink sm:block"
          >
            Sign in
          </Link>
          <Button className={btnPrimary} render={<Link href="/dashboard" />}>
            Open desk
          </Button>
        </div>
      </nav>
    </header>
  );
}
