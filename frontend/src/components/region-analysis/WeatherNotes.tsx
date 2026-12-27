"use client";

import { ArrowDown, ArrowUp, Info, Minus } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import type { RegionAnalysisResponse } from "@/lib/regionTypes";
import { DarkCard } from "./DarkCard";

const ICON = { up: ArrowUp, down: ArrowDown, neutral: Minus };
const TONE = { high: "text-red-300", moderate: "text-amber-300", low: "text-slate-400" };

/** Plain-language weather rules. They do not say why the model gave its score. */
export default function WeatherNotes({ items }: { items: RegionAnalysisResponse["feature_importance"] }) {
  const { tx } = useLang();
  if (!items?.length) return null;
  return (
    <DarkCard title={tx("Weather conditions explained")} icon={Info}>
      <ul className="divide-y divide-slate-700/60">
        {items.map((n) => {
          const Icon = ICON[n.direction];
          return (
            <li key={n.feature} className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
              <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${TONE[n.impact]}`} />
              <p className="text-[12px] leading-snug text-slate-300"><b className="font-semibold text-slate-100">{tx(n.feature)}:</b> {n.explanation}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">General fire-weather rules. The model also uses the season, vegetation and elevation, so its score can differ from these notes.</p>
    </DarkCard>
  );
}
