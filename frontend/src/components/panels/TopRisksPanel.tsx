"use client";

import { Flame, Navigation } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { PANEL } from "@/lib/constants";
import { riskBand } from "@/lib/risk";
import { useHeatmapSummary } from "@/hooks/useHeatmap";
import { useLang } from "@/components/auth/LanguageProvider";

/** The five map cells with the highest model score; clicking one zooms there and checks that point. */
export function TopRisksBody({ onPick }: { onPick?: () => void }) {
  const { lang, t } = useLang();
  const { top } = useHeatmapSummary();
  if (!top.length) return null;

  const open = (lat: number, lon: number) => {
    const s = useAppStore.getState();
    s.setPredictionMode(true);
    s.setFlyTo({ lat, lon, zoom: 9 });
    s.setSelectedPoint({ lat, lon });
    onPick?.();
  };

  return (
    <div>
        <div className="mb-1.5 flex items-center gap-2 px-1">
          <Flame className="h-3.5 w-3.5 text-orange-500" />
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("dashboard", "highest")}</p>
        </div>
        {top.map((h, i) => {
          const b = riskBand(h.risk);
          return (
            <button key={`${h.lat}-${h.lon}`} onClick={() => open(h.lat, h.lon)}
              className="group flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-slate-50">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-bold text-slate-500">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[12px] text-slate-700">{h.lat.toFixed(1)}°N, {h.lon.toFixed(1)}°E</span>
                <span className="block text-[10.5px]" style={{ color: b.color }}>{lang === "hi" ? b.labelHi : b.label}</span>
              </span>
              <span className="text-[13px] font-bold tabular-nums" style={{ color: b.color }}>{h.risk.toFixed(1)}%</span>
              <Navigation className="h-3 w-3 text-slate-300 transition-colors group-hover:text-blue-500" />
            </button>
          );
        })}
    </div>
  );
}

export default function TopRisksPanel() {
  const { top } = useHeatmapSummary();
  if (!top.length) return null;
  return <div className={`${PANEL} pointer-events-auto min-h-[110px] overflow-y-auto p-3`}><TopRisksBody /></div>;
}
