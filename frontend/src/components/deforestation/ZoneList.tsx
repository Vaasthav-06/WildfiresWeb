"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, RotateCcw, Trees } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { TREND_STYLE, fmtArea, fmtSigned, type Trend, type Zone } from "@/lib/deforestation";

interface Props {
  zones: Zone[];
  status: "pending" | "error" | "success";
  error?: string;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onRetry: () => void;
}

const LEGEND: Trend[] = ["declining", "stable", "improving"];

/** Left card: the monitored reserves (biggest decline first) and the colour legend. */
export default function ZoneList({ zones, status, error, selectedId, onSelect, onRetry }: Props) {
  const { tx } = useLang();
  // Folded by default on phones so the map stays visible.
  // null = not toggled yet: CSS decides (folded below 640 px, open above).
  const [open, setOpen] = useState<boolean | null>(null);
  const toggle = () => setOpen((o) => !(o ?? window.matchMedia("(min-width: 640px)").matches));
  const body = open === null ? "hidden sm:contents" : open ? "contents" : "hidden";
  const chevron = open === null ? "sm:rotate-180" : open ? "rotate-180" : "";

  return (
    <div className="pointer-events-auto flex min-h-0 max-h-full w-[17rem] flex-col overflow-hidden rounded-2xl bg-white/95 shadow-xl shadow-slate-900/10 ring-1 ring-slate-200/80 backdrop-blur">
      <button onClick={toggle} aria-expanded={open ?? undefined} className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50">
        <Trees className="h-4 w-4 text-emerald-600" />
        <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500">{tx("Monitored areas")}</span>
        {status === "success" && <span className="ml-auto text-[12px] font-semibold tabular-nums text-slate-400">{zones.length}</span>}
        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${status === "success" ? "" : "ml-auto"} ${chevron}`} />
      </button>

      <div className={body}>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {status === "pending" &&
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="m-1 h-[52px] animate-pulse rounded-lg bg-slate-100" />)}

        {status === "error" && (
          <div className="flex flex-col items-center gap-2 px-3 py-5 text-center">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            <p className="text-[12.5px] leading-relaxed text-slate-600">{tx(error || "Could not load the monitored areas.")}</p>
            <button onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-slate-700">
              <RotateCcw className="h-3 w-3" /> {tx("Try again")}
            </button>
          </div>
        )}

        {status === "success" && zones.length === 0 && (
          <p className="px-3 py-5 text-center text-[12.5px] text-slate-500">No measured vegetation data is stored yet.</p>
        )}

        {zones.map((z) => {
          const st = TREND_STYLE[z.summary.trend];
          const sel = z.id === selectedId;
          return (
            <button
              key={z.id}
              onClick={() => onSelect(z.id)}
              aria-pressed={sel}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${sel ? "bg-emerald-50 ring-1 ring-emerald-300" : "hover:bg-slate-50"}`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: st.color }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-slate-800">{z.name}</span>
                <span className="block truncate text-[11.5px] text-slate-500">
                  {[z.state, z.area_ha ? fmtArea(z.area_ha) : null, z.official_boundary ? null : "approx. boundary"].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-[11.5px] font-semibold" style={{ color: st.color }}>{tx(st.label)}</span>
                <span className="block text-[11px] tabular-nums text-slate-400">{fmtSigned(z.summary.fitted_change)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-slate-100 px-4 py-2.5">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {LEGEND.map((t) => (
            <span key={t} className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
              <span className="h-2 w-2 rounded-full" style={{ background: TREND_STYLE[t].color }} />
              {tx(TREND_STYLE[t].label)}
            </span>
          ))}
        </div>
        <p className="mt-1 text-[11px] leading-snug text-slate-400">Trend in NDVI greenness, Sentinel-2, 2019 onward.</p>
      </div>
      </div>
    </div>
  );
}
