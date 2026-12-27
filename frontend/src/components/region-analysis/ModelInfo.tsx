"use client";

import Link from "next/link";
import { Cpu } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { fmtIST } from "@/lib/geofence";
import type { RegionAnalysisResponse } from "@/lib/regionTypes";
import { DarkCard } from "./DarkCard";

export default function ModelInfo({ model, updated }: { model: RegionAnalysisResponse["model"]; updated: string }) {
  const { tx } = useLang();
  const rows = [[tx("Model"), model.name], ["Inputs", String(model.feature_count)], [tx("Updated"), fmtIST(updated)]];
  return (
    <DarkCard title={tx("Model")} icon={Cpu}>
      <dl className="space-y-1.5 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3"><dt className="text-slate-400">{k}</dt><dd className="text-right font-medium text-slate-100">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
        This is the live map model, not the main model of the research paper. See <Link href="/model-explanation" className="underline decoration-slate-500 underline-offset-2 hover:text-slate-200">Model Metrics</Link>.
      </p>
    </DarkCard>
  );
}
