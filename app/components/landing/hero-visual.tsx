/**
 * Hero line art: a faint grid, three concentric dashed orbits rotating at
 * different speeds, a violet glow and a central K mark. One static SVG, all
 * motion via CSS `transform` on groups — no canvas, no JS.
 */
export function HeroVisual({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 800 800" fill="none" aria-hidden className={className}>
      <defs>
        <radialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#836ef9" stopOpacity="0.28" />
          <stop offset="52%" stopColor="#836ef9" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#836ef9" stopOpacity="0" />
        </radialGradient>

        <pattern id="hero-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" stroke="#ffffff" strokeOpacity="0.05" strokeWidth="1" />
        </pattern>

        <radialGradient id="hero-mask-grad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity="1" />
          <stop offset="62%" stopColor="#fff" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>

        <mask id="hero-mask">
          <rect width="800" height="800" fill="url(#hero-mask-grad)" />
        </mask>
      </defs>

      {/* Grid, faded toward the edges by the mask. */}
      <rect width="800" height="800" fill="url(#hero-grid)" mask="url(#hero-mask)" />

      {/* Cross hairs. */}
      <path d="M0 400H800M400 0V800" stroke="#ffffff" strokeOpacity="0.035" strokeWidth="1" />

      {/* Soft violet bloom. */}
      <circle cx="400" cy="400" r="330" fill="url(#hero-glow)" />

      {/* Outer orbit. */}
      <g className="animate-orbit" style={{ transformOrigin: "400px 400px", animationDuration: "150s" }}>
        <circle
          cx="400"
          cy="400"
          r="312"
          stroke="#ffffff"
          strokeOpacity="0.08"
          strokeWidth="1"
          strokeDasharray="1 9"
        />
        <circle cx="712" cy="400" r="3.5" fill="#836ef9" />
        <circle cx="400" cy="88" r="2" fill="#a896ff" fillOpacity="0.8" />
      </g>

      {/* Middle orbit, counter-rotating. */}
      <g className="animate-orbit-reverse" style={{ transformOrigin: "400px 400px", animationDuration: "100s" }}>
        <circle
          cx="400"
          cy="400"
          r="244"
          stroke="#836ef9"
          strokeOpacity="0.22"
          strokeWidth="1.2"
          strokeDasharray="2 12"
        />
        <circle cx="400" cy="156" r="3.5" fill="#836ef9" />
        <circle cx="644" cy="400" r="2.5" fill="#a896ff" />
        <circle cx="220" cy="400" r="2" fill="#836ef9" fillOpacity="0.7" />
      </g>

      {/* Inner orbit. */}
      <g className="animate-orbit" style={{ transformOrigin: "400px 400px", animationDuration: "70s" }}>
        <circle
          cx="400"
          cy="400"
          r="176"
          stroke="#ffffff"
          strokeOpacity="0.09"
          strokeWidth="1"
          strokeDasharray="1 7"
        />
        <circle cx="400" cy="576" r="3" fill="#836ef9" />
      </g>

      {/* Ring ticks. */}
      <g stroke="#836ef9" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round">
        <path d="M400 76v12M400 712v12M76 400h12M712 400h12" />
      </g>

      {/* Center mark. */}
      <g transform="translate(400 400)">
        <rect
          x="-36"
          y="-36"
          width="72"
          height="72"
          rx="16"
          fill="#0b0b10"
          stroke="#836ef9"
          strokeOpacity="0.55"
          strokeWidth="1.3"
        />
        <path
          d="M-13 -17V17M-13 0L11 -17M-13 0L11 17"
          stroke="#f4f3f8"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
