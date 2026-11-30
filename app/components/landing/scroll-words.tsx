"use client";

import { useEffect, useRef, useState } from "react";

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * A full-bleed 80vh panel whose words light up one at a time as it crosses the
 * viewport.
 *
 * Deliberately not sticky: the landing root sets `overflow-x: hidden`, which
 * makes it a scroll container and silently breaks `position: sticky`, so a
 * pinned panel scrolls away and clips its own text. Driving the reveal from the
 * section's own bounding rect needs no pinning and no extra page height.
 *
 * The reveal window is shorter than the full pass, so the passage is already
 * fully lit while the panel is still the focus of the screen.
 */
export function ScrollWords({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setProgress(1);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the panel top reaches 88% of the viewport, 1 when it reaches
      // 22%. Roughly two thirds of a screen of travel for the whole passage.
      const t = clamp01((vh * 0.88 - rect.top) / (vh * 0.66));
      setProgress(t);
      setOffset((0.5 - t) * 44);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const words = text.trim().split(/\s+/);
  const total = words.length;

  return (
    <section
      ref={ref}
      className={`relative flex h-[100svh] items-center overflow-hidden bg-[#0b0d10] ${className}`}
    >
      <div
        className="mx-auto grid w-full max-w-6xl px-6"
        style={{ transform: `translate3d(0, ${offset.toFixed(2)}px, 0)` }}
      >
        <p className="max-w-2xl font-display text-[clamp(1rem,2.2vw,1.9rem)] font-medium leading-[1.5] tracking-[-0.01em] text-white">
          {words.map((word, i) => {
            const lit = clamp01((progress - i / total) * total * 1.35);
            return (
              <span key={`${i}-${word}`} style={{ opacity: 0.16 + lit * 0.84 }}>
                {word}
                {i < total - 1 ? " " : ""}
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}
