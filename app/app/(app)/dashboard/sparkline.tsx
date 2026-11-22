/**
 * A plain SVG equity curve. No chart library: the shape is a polyline over a
 * fixed viewBox that the browser scales, which is enough for one line and keeps
 * the bundle free of a dependency.
 *
 * A single point is drawn as a flat line rather than a dot, because a session
 * with one snapshot should look like "no movement yet", not a broken chart.
 */
export function Sparkline({
  values,
  height = 140,
}: {
  values: number[];
  height?: number;
}) {
  const width = 640;
  const pad = 6;
  const innerWidth = width - pad * 2;
  const innerHeight = height - pad * 2;

  if (values.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-md bg-neutral-50 text-xs text-neutral-400"
        style={{ height }}
      >
        No equity points yet. The worker records one every 30 seconds.
      </div>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;

  // Map a value to the y axis. A flat series sits on the centre line.
  const yOf = (value: number) =>
    span === 0 ? height / 2 : pad + (1 - (value - min) / span) * innerHeight;

  let points: Array<readonly [number, number]>;
  if (values.length === 1) {
    points = [
      [pad, height / 2],
      [width - pad, height / 2],
    ];
  } else {
    const stepX = innerWidth / (values.length - 1);
    points = values.map((value, index) => [pad + index * stepX, yOf(value)] as const);
  }

  const line = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const area =
    `M ${pad},${height - pad} L ` +
    points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" L ") +
    ` L ${width - pad},${height - pad} Z`;

  const rising = (values[values.length - 1] ?? 0) >= (values[0] ?? 0);
  const stroke = rising ? "#10b981" : "#ef4444";
  const fill = rising ? "#10b98114" : "#ef444414";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      style={{ height }}
      preserveAspectRatio="none"
      role="img"
      aria-label="Equity curve"
    >
      <path d={area} fill={fill} stroke="none" />
      <polyline
        points={line}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
