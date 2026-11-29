"use client";

import { useEffect, useRef } from "react";

/**
 * Counts up to a value the first time it scrolls into view.
 *
 * Animates by writing `textContent` in a rAF loop rather than calling setState
 * on every frame — the React compiler rejects synchronous state writes inside
 * an effect, and per-frame renders would be wasteful anyway. Honours
 * `prefers-reduced-motion` by rendering the final value immediately.
 */
export function CountUp({
  value,
  prefix = "",
  suffix = "",
  duration = 1200,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const final = `${prefix}${value}${suffix}`;

    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.textContent = final;
      return;
    }

    let frame = 0;
    let start = 0;

    const step = (now: number) => {
      if (!start) start = now;
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = `${prefix}${Math.round(value * eased)}${suffix}`;
      if (progress < 1) {
        frame = requestAnimationFrame(step);
      } else {
        el.textContent = final;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        observer.disconnect();
        frame = requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, prefix, suffix, duration]);

  // Server-rendered text is the final value, so no-JS and pre-intersection
  // states both read correctly.
  return (
    <span ref={ref}>
      {prefix}
      {value}
      {suffix}
    </span>
  );
}
