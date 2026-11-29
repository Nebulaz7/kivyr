/**
 * Shared class strings for the landing page.
 *
 * Kept in one place so every button, eyebrow and surface matches; Tailwind has
 * no runtime composition here, just concatenated strings.
 */

export const btnPrimary =
  "group inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-medium text-canvas transition-all duration-300 hover:bg-accent-bright hover:shadow-[0_12px_44px_-12px_rgba(131,110,249,0.85)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

export const btnGhost =
  "group inline-flex h-11 items-center justify-center gap-2 rounded-full border border-line px-6 text-sm font-medium text-ink transition-colors duration-300 hover:border-muted/50 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";

export const btnSmall =
  "inline-flex h-8 items-center justify-center rounded-full border border-line px-3 text-xs font-medium text-muted transition-colors hover:border-muted/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export const eyebrow =
  "font-mono text-[11px] uppercase tracking-[0.28em] text-muted";

export const surface =
  "rounded-2xl border border-line bg-surface/60";
