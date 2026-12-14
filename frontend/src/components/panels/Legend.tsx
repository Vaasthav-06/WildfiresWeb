"use client";

import { PANEL } from "@/lib/constants";
import { RISK_BANDS } from "@/lib/risk";
import { useHeatmapSummary } from "@/hooks/useHeatmap";
import { useLang } from "@/components/auth/LanguageProvider";

function fmtTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Risk bands with how many map cells fall in each one right now. */
export default function Legend() {
  const { lang, t } = useLang();
  const { data, counts, total } = useHeatmapSummary();
  const max = Math.max(1, ...Object.values(counts));

  return (
    <div className="absolute bottom-6 right-4 z-30 hidden w-64 md:block">
      <div className={`${PANEL} p-3.5`}>
        <div className="mb-2 flex items-baseline justify-between">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("dashboard", "legend")}</p>
          {total > 0 && <p className="text-[10px] tabular-nums text-slate-400">{total} {t("dashboard", "cells")}</p>}
        </div>
        <div className="space-y-[3px]">
          {[...RISK_BANDS].reverse().map((b) => (
            <div key={b.key} className="flex items-center gap-2 text-[12px]">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: b.color }} />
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
          <p className="mt-1 text-[10.5px] text-slate-400">{t("dashboard", "updated")}: {fmtTime(data.generated_at)}</p>
        )}
      </div>
    </div>
  );
}
