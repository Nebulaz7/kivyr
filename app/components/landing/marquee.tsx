"use client";

import type { ReactNode } from "react";

/**
 * Seamless infinite marquee: two identical copies of the content inside a
 * `w-max` track, translated by half its width. Pure CSS transform, so it costs
 * nothing beyond compositing.
 */
export function Marquee({
  children,
  reverse = false,
  className = "",
}: {
  children: ReactNode;
  reverse?: boolean;
  className?: string;
}) {
  return (
    <div className={`edge-fade overflow-hidden ${className}`}>
      <div className={`flex w-max ${reverse ? "animate-marquee-reverse" : "animate-marquee"}`}>
        <div className="flex shrink-0 items-center gap-10 pr-10">{children}</div>
        <div className="flex shrink-0 items-center gap-10 pr-10" aria-hidden>
          {children}
        </div>
      </div>
    </div>
  );
}
