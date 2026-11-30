"use client";

import { useEffect, useRef } from "react";

const NIGHT: [number, number, number] = [11, 13, 16]; // #0b0d10
const DUSK: [number, number, number] = [27, 17, 56]; // deep violet

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const readProgress = (track: HTMLElement) => {
  const rect = track.getBoundingClientRect();
  const span = rect.height - window.innerHeight;
  return span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 1;
};

/**
 * Pinned statement: the problem lands line by line, then the answer, while the
 * panel washes from near black to deep violet. The colour is one solid value
 * written per frame, so it stays a flat fill and never becomes a gradient.
 *
 * The sticky panel only works if no ancestor is a scroll container. The landing
 * root therefore uses `overflow-x: clip`, not `overflow-x: hidden`.
 */
export function ScrollWords({
  problem,
  answer,
  className = "",
}: {
  problem: string[];
  answer: string[];
  className?: string;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const section = sectionRef.current;
    const track = trackRef.current;
    const lines = lineRef.current.filter((node): node is HTMLSpanElement => node !== null);
    if (!section || !track || lines.length === 0) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      section.style.backgroundColor = `rgb(${DUSK.join(", ")})`;
      for (const line of lines) {
        line.style.opacity = "1";
        line.style.transform = "none";
      }
      return;
    }

    const problemCount = problem.length;

    const paint = (progress: number) => {
      const warmth = smoothstep(0.04, 0.86, progress);
      const channels = NIGHT.map((from, i) => Math.round(from + (DUSK[i] - from) * warmth));
      section.style.backgroundColor = `rgb(${channels.join(", ")})`;

      lines.forEach((line, index) => {
        const isAnswer = index >= problemCount;
        const order = isAnswer ? index - problemCount : index;
        // The answer waits for the problem to finish landing.
        const start = isAnswer ? 0.46 + order * 0.11 : 0.04 + order * 0.11;
        const local = smoothstep(start, start + 0.2, progress);

        line.style.opacity = `${0.14 + 0.86 * local}`;
        line.style.transform = `translateY(${(1 - local) * 18}px)`;
      });
    };

    let frame = 0;
    let last = -1;

    const tick = () => {
      const progress = readProgress(track);
      if (Math.abs(progress - last) > 0.0015) {
        last = progress;
        paint(progress);
      }
      frame = requestAnimationFrame(tick);
    };

    paint(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // Depend on the counts, not the arrays: the props are fresh identities on
    // every render and would restart the loop for no reason.
  }, [problem.length, answer.length]);

  const allLines = [
    ...problem.map((text) => ({ text, answer: false })),
    ...answer.map((text) => ({ text, answer: true })),
  ];

  return (
    <section
      ref={sectionRef}
      className={`relative border-b border-line/20 ${className}`}
      style={{ backgroundColor: "rgb(11, 13, 16)" }}
    >
      <div ref={trackRef} className="relative h-[200svh]">
        <div className="sticky top-0 h-svh overflow-hidden">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col justify-center px-6">
            <div className="max-w-3xl space-y-2">
              {allLines.map((line, index) => (
                <span
                  key={line.text}
                  ref={(node) => {
                    lineRef.current[index] = node;
                  }}
                  style={{ opacity: 0.14 }}
                  className={`block text-[clamp(1.25rem,3.2vw,2.4rem)] font-medium leading-[1.15] tracking-[-0.02em] will-change-[opacity,transform] ${
                    line.answer ? "text-[#a48bff]" : "text-white"
                  }`}
                >
                  {line.text}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
