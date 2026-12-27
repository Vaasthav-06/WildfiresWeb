"use client";

import { useMemo, useState } from "react";
import type { TrendSummary, YearPoint } from "@/lib/deforestation";

const W = 440, H = 220, PAD = { t: 16, r: 16, b: 30, l: 44 };

function niceTicks(min: number, max: number, count = 4) {
  const step = Math.max(0.005, Math.ceil(((max - min) / count) * 200) / 200); // multiples of 0.005
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Number(v.toFixed(3)));
  return ticks;
}

/** Yearly NDVI line with the fitted straight trend line (dashed). Hover or tap a year to read its values. */
export default function NdviChart({ points, summary, color }: { points: YearPoint[]; summary: TrendSummary; color: string }) {
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const ys = points.map((p) => p.ndvi);
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = Math.max(0.01, (hi - lo) * 0.25);
    const ticks = niceTicks(lo - pad, hi + pad);
    const yMin = ticks[0], yMax = ticks[ticks.length - 1];
    const x0 = points[0].year, x1 = points[points.length - 1].year;
    const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
    const x = (year: number) => PAD.l + (x1 === x0 ? pw / 2 : ((year - x0) / (x1 - x0)) * pw);
    const y = (v: number) => PAD.t + ph * (1 - (v - yMin) / (yMax - yMin || 1));
    // Fitted line passes through the mean point with the reported slope.
    const mx = points.reduce((a, p) => a + p.year, 0) / points.length;
    const my = ys.reduce((a, v) => a + v, 0) / ys.length;
    const fit = (year: number) => my + summary.slope_per_year * (year - mx);
    return { x, y, ticks, x0, x1, fit };
  }, [points, summary.slope_per_year]);

  const { x, y, ticks, x0, x1, fit } = geo;
  const digits = ticks.every((t) => Math.abs(t * 100 - Math.round(t * 100)) < 1e-6) ? 2 : 3;  // 0.825 must not read 0.82
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)},${y(p.ndvi).toFixed(1)}`).join(" ");
  const area = `${line} L${x(x1)},${H - PAD.b} L${x(x0)},${H - PAD.b} Z`;
  const h = hover !== null ? points[hover] : null;

  const pick = (clientX: number, rect: DOMRect) => {
    const sx = ((clientX - rect.left) / rect.width) * W;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.year) - sx) < Math.abs(x(points[best].year) - sx)) best = i; });
    setHover(best);
  };

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label={`NDVI by year, ${x0} to ${x1}`}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="ndvi-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#E2E8F0" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px] tabular-nums">{t.toFixed(digits)}</text>
          </g>
        ))}
        {points.map((p) => (
          <text key={p.year} x={x(p.year)} y={H - 10} textAnchor="middle" className="fill-slate-500 text-[11px] tabular-nums">{p.year}</text>
        ))}
        <path d={area} fill="url(#ndvi-fill)" />
        {points.length > 1 && (
          <line x1={x(x0)} y1={y(fit(x0))} x2={x(x1)} y2={y(fit(x1))} stroke="#475569" strokeWidth={1.5} strokeDasharray="5 4" />
        )}
        <path d={line} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {h && <line x1={x(h.year)} x2={x(h.year)} y1={PAD.t} y2={H - PAD.b} stroke="#94A3B8" strokeDasharray="3 3" />}
        {points.map((p, i) => (
          <circle key={p.year} cx={x(p.year)} cy={y(p.ndvi)} r={hover === i ? 5.5 : 3.5} fill="white" stroke={color} strokeWidth={2} />
        ))}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-1 rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-[11px] leading-snug text-white shadow-lg"
          style={{ left: `${(x(h.year) / W) * 100}%`, transform: `translateX(${x(h.year) > W * 0.6 ? "-105%" : "5%"})` }}
        >
          <div className="font-semibold">{h.year} season</div>
          <div className="tabular-nums">NDVI {h.ndvi.toFixed(3)}</div>
          {h.vegetated_pct != null && <div className="tabular-nums">Green cover {h.vegetated_pct.toFixed(1)}%</div>}
        </div>
      )}
      <div className="mt-1 flex items-center gap-4 px-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: color }} />Measured NDVI</span>
        {points.length > 1 && <span className="flex items-center gap-1.5"><span className="w-4 border-t-[1.5px] border-dashed border-slate-600" />Trend line</span>}
      </div>
    </div>
  );
}
