/** The Kivyr mark: a geometric K inside a hairline rounded square. */
export function KMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="7"
        stroke="currentColor"
        strokeOpacity="0.32"
        strokeWidth="1.2"
      />
      <path
        d="M8.5 6.5v11M8.5 12l6-5.5M8.5 12l6 5.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
