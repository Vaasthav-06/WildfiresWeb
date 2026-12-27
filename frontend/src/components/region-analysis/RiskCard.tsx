"use client";

import { Shield } from "lucide-react";
import { riskBand, RISK_GRADIENT_CSS } from "@/lib/risk";
import { useLang } from "@/components/auth/LanguageProvider";
import { DarkCard } from "./DarkCard";

/** Model score of the reserve's point, with the same 8 bands and colours as the fire risk map. */
export default function RiskCard({ probability, point }: { probability: number; point: { lat: number; lon: number } }) {
  const { lang, tx } = useLang();
  const band = riskBand(probability);
  return (
    <DarkCard title={tx("Fire risk")} icon={Shield}>
      <div className="flex items-end justify-between gap-3">
        <span className="text-[36px] font-bold leading-none tabular-nums text-white">{probability.toFixed(1)}%</span>
        <span className="flex items-center gap-1.5 rounded-full bg-slate-900/70 px-3 py-1 text-[12px] font-semibold text-white ring-1 ring-white/15">
          <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40" style={{ background: band.color }} />
          {lang === "hi" ? band.labelHi : band.label}
        </span>
      </div>
      <div className="relative mt-4 h-2 rounded-full" style={{ background: RISK_GRADIENT_CSS }}>
        <span className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${Math.min(100, Math.max(0, probability))}%`, background: band.color }} />
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
        Model score for one point inside the reserve ({point.lat.toFixed(2)}°N, {point.lon.toFixed(2)}°E). It ranks places by risk; it is not the exact chance of a fire.
      </p>
    </DarkCard>
  );
}
