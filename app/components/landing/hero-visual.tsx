/**
 * Hero line art: a faint grid, three concentric dashed orbits rotating slowly,
 * and a central K mark. Thin ink strokes only — no fills, no glow.
 */
export function HeroVisual({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 800 800" fill="none" aria-hidden className={className}>
      <defs>
        <pattern id="hero-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" stroke="#0a0a0b" strokeOpacity="0.06" strokeWidth="1" />
        </pattern>
        <radialGradient id="hero-fade" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity="1" />
          <stop offset="70%" stopColor="#fff" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id="hero-mask">
          <rect width="800" height="800" fill="url(#hero-fade)" />
        </mask>
      </defs>

      <rect width="800" height="800" fill="url(#hero-grid)" mask="url(#hero-mask)" />
      <path d="M0 400H800M400 0V800" stroke="#0a0a0b" strokeOpacity="0.05" strokeWidth="1" />

      <g className="animate-orbit" style={{ transformOrigin: "400px 400px", animationDuration: "150s" }}>
        <circle cx="400" cy="400" r="312" stroke="#0a0a0b" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="1 9" />
        <circle cx="712" cy="400" r="3" fill="#0a0a0b" />
      </g>

      <g className="animate-orbit-reverse" style={{ transformOrigin: "400px 400px", animationDuration: "100s" }}>
        <circle cx="400" cy="400" r="244" stroke="#0a0a0b" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="2 12" />
        <circle cx="400" cy="156" r="3" fill="#0a0a0b" />
        <circle cx="220" cy="400" r="2" fill="#0a0a0b" fillOpacity="0.6" />
      </g>

      <g className="animate-orbit" style={{ transformOrigin: "400px 400px", animationDuration: "70s" }}>
        <circle cx="400" cy="400" r="176" stroke="#0a0a0b" strokeOpacity="0.14" strokeWidth="1" strokeDasharray="1 7" />
        <circle cx="400" cy="576" r="2.5" fill="#0a0a0b" />
      </g>

      <g transform="translate(400 400)">
        <rect x="-34" y="-34" width="68" height="68" fill="#ffffff" stroke="#0a0a0b" strokeOpacity="0.5" strokeWidth="1.2" />
        <path d="M-12 -16V16M-12 0L10 -16M-12 0L10 16" stroke="#0a0a0b" strokeWidth="2.4" strokeLinecap="square" />
      </g>
    </svg>
  );
}
