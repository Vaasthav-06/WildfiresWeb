"use client";

import { Crosshair, X } from "lucide-react";
import { RISK_GRADIENT_CSS, riskBand } from "@/lib/risk";
import { useLang } from "@/components/auth/LanguageProvider";

interface Props {
  lat: number;        // cell centre
  lon: number;
  risk: number;       // exact model score of the cell (0-100)
  pinned?: boolean;
  onClose?: () => void;
  onCheck?: () => void;
}

/** Band colour lifted towards white so dark bands (green, deep red, purple) read well on the dark card. */
function readable(hex: string, amount = 0.35) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${c.map((v) => Math.round(v + (255 - v) * amount)).join(",")})`;
}

/** Card with the exact model score of one 0.5 degree grid cell (hover preview or pinned on click). */
export default function RiskCellCard({ lat, lon, risk, pinned, onClose, onCheck }: Props) {
  const { lang, tx } = useLang();
  const band = riskBand(risk);
  const label = lang === "hi" ? band.labelHi : band.label;

  return (
    <div className={`w-56 overflow-hidden rounded-xl bg-slate-950/85 text-white shadow-2xl shadow-black/40 ring-1 ring-white/10 backdrop-blur-md ${pinned ? "risk-card-pop" : ""}`}>
      <div className="h-1 w-full" style={{ background: band.color }} />
      <div className="px-3.5 pb-3 pt-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">{tx("Fire risk")}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: readable(band.color) }}>
              <span className="h-2 w-2 rounded-full" style={{ background: band.color, boxShadow: `0 0 0 3px ${band.color}33` }} />
              {label}
            </p>
          </div>
          <div className="flex items-start gap-1">
            <p className="text-[22px] font-bold leading-none tabular-nums">
              {risk.toFixed(1)}<span className="ml-0.5 text-[12px] font-semibold text-slate-400">%</span>
            </p>
            {pinned && onClose && (
              <button onClick={onClose} aria-label="Close" className="-mr-1.5 -mt-1 rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="relative mt-3 h-1.5 rounded-full" style={{ background: RISK_GRADIENT_CSS }}>
          <span
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md transition-[left] duration-200"
            style={{ left: `${Math.min(100, Math.max(0, risk))}%`, background: band.color }}
          />
        </div>
        <div className="mt-1 flex justify-between text-[9px] tabular-nums text-slate-500">
          <span>0</span><span>50</span><span>100</span>
        </div>

        <p className="mt-2 font-mono text-[10.5px] text-slate-400">
          {lat.toFixed(1)}°N · {lon.toFixed(1)}°E <span className="font-sans text-slate-500">· 0.5° cell</span>
        </p>

        {pinned ? (
          onCheck && (
            <button
              onClick={onCheck}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2 py-1.5 text-[11.5px] font-semibold text-white ring-1 ring-white/15 transition-colors hover:bg-white/20"
            >
              <Crosshair className="h-3.5 w-3.5" /> {tx("Live check at this spot")}
            </button>
          )
        ) : (
          <p className="mt-1.5 text-[10px] text-slate-400">{tx("Click for details")}</p>
        )}
      </div>
    </div>
  );
}
