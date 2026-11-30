"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Reveals a passage one word at a time as the page scrolls.
 *
 * The wrapper is taller than the viewport and the text is pinned inside it, so
 * scroll distance becomes reading time. Word opacity is a pure function of that
 * distance, which keeps it smooth without animating anything on a timer.
 */
export function ScrollWords({ text, className = "" }: { text: string; className?: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setProgress(1);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      const next = span > 0 ? -rect.top / span : 1;
      setProgress(Math.min(1, Math.max(0, next)));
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

  return (
    <div ref={wrapRef} className={`relative h-[240vh] ${className}`}>
      <div className="sticky top-[10vh] flex h-[80vh] items-center">
        <p className="font-display text-[clamp(1.35rem,2.5vw,2.15rem)] font-medium leading-[1.45] tracking-[-0.01em] text-white">
          {words.map((word, i) => {
            // Each word starts fading in when the passage is roughly at its
            // position, and a word is fully lit after about two words' travel.
            const local = Math.min(1, Math.max(0, (progress - i / words.length) * words.length * 1.5));
            return (
              <span key={`${word}-${i}`} style={{ opacity: 0.14 + local * 0.86 }}>
                {word}
                {i < words.length - 1 ? " " : ""}
              </span>
            );
          })}
        </p>
      </div>
    </div>
  );
}
