import Link from "next/link";
import { Button } from "@ui-sdk/react/button";
import { btnPrimary } from "./styles";

/** Sticky top bar: wordmark, anchors, and the desk CTA. */
export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-canvas/80 backdrop-blur-xl">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="font-display text-xl font-semibold tracking-tight text-ink">
          kivyr
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          <a href="#how" className="text-sm text-muted transition-colors hover:text-ink">
            How it works
          </a>
          <a href="#faq" className="text-sm text-muted transition-colors hover:text-ink">
            FAQ
          </a>
          <Link href="/quickstart" className="text-sm text-muted transition-colors hover:text-ink">
            Quickstart
          </Link>
          <Link href="/marketplace" className="text-sm text-muted transition-colors hover:text-ink">
            Marketplace
          </Link>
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
