"use client";

import { useRef, type ReactNode } from "react";

/**
 * A card whose violet spotlight follows the pointer. Writes CSS custom
 * properties directly on the node (no React state), which keeps the mousemove
 * path off the render loop.
 */
export function SpotlightCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    el.style.setProperty("--my", `${event.clientY - rect.top}px`);
  }

  return (
    <div ref={ref} onPointerMove={onPointerMove} className={`spotlight-card ${className}`}>
      {children}
    </div>
  );
}
