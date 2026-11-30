/**
 * Pixel-art desktop. Everything sits on a 4-unit grid and is drawn with
 * `crispEdges`, so it stays sharp at any size without an image asset.
 * The screen holds four candlesticks, which is the whole product in one glyph.
 */
export function PixelComputer({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Pixelated computer"
      shapeRendering="crispEdges"
    >
      {/* bezel */}
      <path d="M8 8h48v36H8z" fill="currentColor" />
      {/* screen */}
      <path d="M12 12h40v28H12z" style={{ fill: "var(--color-raised)" }} />
      {/* candles */}
      <path d="M17 22h4v12h-4zM25 18h4v16h-4zM33 26h4v8h-4zM41 20h4v14h-4z" fill="currentColor" />
      {/* stand */}
      <path d="M29 44h6v6h-6zM20 50h24v4H20z" fill="currentColor" />
    </svg>
  );
}
