"use client";

import { PANEL } from "@/lib/constants";
import { RISK_BANDS, RISK_GRADIENT_CSS } from "@/lib/risk";
import { useHeatmapSummary } from "@/hooks/useHeatmap";
import { useLang } from "@/components/auth/LanguageProvider";

function fmtTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** Risk bands with how many map cells fall in each one right now. */
export function LegendBody() {
  const { lang, t } = useLang();
  const { data, counts, total } = useHeatmapSummary();
  const max = Math.max(1, ...Object.values(counts));

  return (
    <div>
        <div className="mb-2 flex items-baseline justify-between">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("dashboard", "legend")}</p>
          {total > 0 && <p className="text-[10px] tabular-nums text-slate-400">{total} {t("dashboard", "cells")}</p>}
        </div>
        <div className="mb-3">
          <div className="h-2 rounded-full ring-1 ring-black/5" style={{ background: RISK_GRADIENT_CSS }} />
          <div className="relative mt-1 h-3 text-[9px] tabular-nums text-slate-400">
            {[0, 20, 40, 60, 80, 100].map((v) => (
              <span key={v} className="absolute -translate-x-1/2" style={{ left: `${v}%` }}>{v}</span>
            ))}
          </div>
        </div>
        <div className="space-y-[3px]">
          {[...RISK_BANDS].reverse().map((b) => (
            <div key={b.key} className="flex items-center gap-2 text-[12px]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: b.color }} />
              <span className="w-[68px] shrink-0 font-medium text-slate-700">{lang === "hi" ? b.labelHi : b.label}</span>
              <span className="w-[52px] shrink-0 tabular-nums text-[11px] text-slate-400">{b.min}–{b.max}%</span>
              <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(counts[b.key] / max) * 100}%`, backgroundColor: b.color }} />
              </span>
              <span className="w-7 shrink-0 text-right tabular-nums text-[11px] text-slate-500">{total ? counts[b.key] : "–"}</span>
            </div>
          ))}
        </div>
        <p className="mt-2.5 border-t border-slate-100 pt-2 text-[10.5px] leading-snug text-slate-500">{t("dashboard", "scoreNote")}</p>
        {data?.source === "model" && data.generated_at && (
          <p className="mt-1 text-[10.5px] text-slate-400">{t("dashboard", "updated")}: {fmtTime(data.generated_at)} IST</p>
        )}
    </div>
  );
}

export default function Legend() {
  return <div className={`${PANEL} pointer-events-auto shrink-0 p-3.5`}><LegendBody /></div>;
}
