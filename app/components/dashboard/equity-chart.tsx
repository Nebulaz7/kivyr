"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  createChart,
  type UTCTimestamp,
} from "lightweight-charts";
import { IconCandles, IconChartLine } from "./icons";

export type EquityPoint = { time: number; value: number };

/**
 * Equity curve on TradingView's lightweight-charts.
 *
 * Line mode plots the raw snapshots; candle mode buckets them into OHLC bars so
 * the same series can be read either way. Everything is display-only — the
 * balances themselves stay strings in the data layer.
 */
export function EquityChart({ points }: { points: EquityPoint[] }) {
  const [mode, setMode] = useState<"line" | "candles">("line");
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b95a1",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "#171b21" },
        horzLines: { color: "#171b21" },
      },
      rightPriceScale: { borderColor: "#232a33" },
      timeScale: { borderColor: "#232a33", timeVisible: true, secondsVisible: false },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#3a424d", labelBackgroundColor: "#232a33" },
        horzLine: { color: "#3a424d", labelBackgroundColor: "#232a33" },
      },
    });

    if (mode === "line") {
      const series = chart.addSeries(LineSeries, {
        color: "#836ef9",
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      series.setData(
        points.map((point) => ({ time: point.time as UTCTimestamp, value: point.value })),
      );
    } else {
      const series = chart.addSeries(CandlestickSeries, {
        upColor: "#34d399",
        downColor: "#f87171",
        wickUpColor: "#34d399",
        wickDownColor: "#f87171",
        borderVisible: false,
      });
      series.setData(
        bucketCandles(points).map((bar) => ({ ...bar, time: bar.time as UTCTimestamp })),
      );
    }

    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [mode, points]);

  return (
    <div>
      <div className="mb-3 flex items-center gap-1 border-b border-neutral-200 pb-3">
        {(["line", "candles"] as const).map((option) => {
          const active = mode === option;
          const Icon = option === "line" ? IconChartLine : IconCandles;
          return (
            <button
              key={option}
              type="button"
              onClick={() => setMode(option)}
              aria-pressed={active}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs uppercase tracking-wide transition-colors ${
                active
                  ? "bg-neutral-100 text-neutral-900"
                  : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              }`}
            >
              <Icon className="size-4" />
              {option}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <div ref={host} className="h-[340px] w-full" />
        {points.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <span className="font-mono text-xs uppercase tracking-wide text-neutral-400">
              Awaiting first snapshot
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Group the snapshot series into OHLC bars of roughly even width. */
function bucketCandles(points: EquityPoint[]): {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}[] {
  if (points.length === 0) return [];

  const target = 48;
  const size = Math.max(1, Math.ceil(points.length / target));
  const bars = [];

  for (let i = 0; i < points.length; i += size) {
    const chunk = points.slice(i, i + size);
    const values = chunk.map((c) => c.value);
    bars.push({
      time: chunk[0]!.time,
      open: chunk[0]!.value,
      high: Math.max(...values),
      low: Math.min(...values),
      close: chunk[chunk.length - 1]!.value,
    });
  }

  return bars;
}
