"use client";

import { m as motion } from "framer-motion";
import { Shield } from "lucide-react";
import { riskBand } from "@/lib/risk";

// Card tint per band; the badge and bar use the band colour of the map legend (lib/risk.ts).
const TINT: Record<string, { bg: string; text: string; ring: string }> = {
  very_low: { bg: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-200" },
  low: { bg: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-200" },
  moderate: { bg: "bg-amber-50", text: "text-amber-700", ring: "ring-amber-200" },
  elevated: { bg: "bg-amber-50", text: "text-amber-700", ring: "ring-amber-200" },
  high: { bg: "bg-orange-50", text: "text-orange-700", ring: "ring-orange-200" },
  very_high: { bg: "bg-red-50", text: "text-red-700", ring: "ring-red-200" },
  severe: { bg: "bg-red-50", text: "text-red-700", ring: "ring-red-200" },
  extreme: { bg: "bg-purple-50", text: "text-purple-700", ring: "ring-purple-200" },
};

interface Props {
  label: string;
  probability: number;
}

export default function RiskCard({ probability }: Props) {
  const band = riskBand(probability);  // same 8 bands as the map, whatever label the server sent
  const cfg = { ...TINT[band.key], color: band.color };
  const label = band.label;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      className={`rounded-2xl ${cfg.bg} ${cfg.ring} ring-1 p-5`}
    >
      <div className="flex items-center gap-2 mb-3">
        <Shield className="h-4 w-4" style={{ color: cfg.color }} />
        <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">Fire Risk</p>
      </div>

      <div className="flex items-end justify-between mb-4">
        <span className={`text-[40px] font-black leading-none tabular-nums ${cfg.text}`}>
          {probability.toFixed(1)}%
        </span>
        <span
          className="rounded-full px-3 py-1 text-[12px] font-bold text-white"
          style={{ background: cfg.color }}
        >
          {label.toUpperCase()}
        </span>
      </div>

      <div className="h-2.5 rounded-full bg-white/60 overflow-hidden mb-3">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, probability)}%` }}
          transition={{ delay: 0.2, duration: 0.6 }}
          className="h-full rounded-full"
          style={{ background: cfg.color }}
        />
      </div>

    </motion.div>
  );
}
