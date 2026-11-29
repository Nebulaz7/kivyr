type IconProps = { className?: string };

const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function IconDesk({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

export function IconLive({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
    </svg>
  );
}

export function IconConnect({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M9 7V4M15 7V4M7 7h10v4a5 5 0 0 1-5 5 5 5 0 0 1-5-5V7ZM12 16v4" />
    </svg>
  );
}

export function IconStore({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 9h16l-1-5H5L4 9Z" />
      <path d="M5 9v10h14V9M9 19v-5h6v5" />
    </svg>
  );
}

export function IconSettings({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" />
    </svg>
  );
}

export function IconSignOut({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
    </svg>
  );
}

export function IconChartLine({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 3v18h18" />
      <path d="m7 14 4-4 3 3 4-6" />
    </svg>
  );
}

export function IconCandles({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 3v18h18" />
      <path d="M8 8v7M6 10h4M13 6v9M11 8h4M17 9v5M15 11h4" />
    </svg>
  );
}

/** Diagonal trend arrow: up for gains, down for losses. */
export function IconTrend({ up, className }: IconProps & { up: boolean }) {
  return (
    <svg {...base} className={className} strokeWidth={2}>
      {up ? (
        <path d="M7 17 17 7M17 7H9M17 7v8" />
      ) : (
        <path d="M7 7l10 10M17 17H9M17 17V9" />
      )}
    </svg>
  );
}
