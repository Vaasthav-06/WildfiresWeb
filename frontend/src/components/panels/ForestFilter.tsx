"use client";

import { Trees } from "lucide-react";
import { PANEL } from "@/lib/constants";
import { useAppStore } from "@/stores/appStore";
import { useReserves } from "@/hooks/useReserves";
import { useLang } from "@/components/auth/LanguageProvider";

/** Reserves with a real outline (OpenStreetMap) or an approximate study area; picking one zooms the map to it. */
export function ForestFilterBody({ onPick }: { onPick?: () => void }) {
  const { t } = useLang();
  const { data: reserves, isError } = useReserves();
  const active = useAppStore((s) => s.activeReserve);
  const setActive = useAppStore((s) => s.setActiveReserve);

  const item = (on: boolean) =>
    `flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${on ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-blue-50"}`;

  return (
    <div>
        <div className="mb-2 flex items-center gap-2">
          <Trees className="h-3.5 w-3.5 text-emerald-600" />
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("dashboard", "reserves")}</p>
        </div>
        <div className="space-y-0.5">
          <button onClick={() => { setActive(null); onPick?.(); }} className={item(!active)}>
            <span className="text-[13px] font-medium">{t("dashboard", "allIndia")}</span>
          </button>
          {reserves?.map((r) => (
            <button key={r.id} onClick={() => { setActive(r); onPick?.(); }} className={item(active?.id === r.id)} title={`${r.name}, ${r.state} · ${r.area}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{r.name}</span>
                <span className={`block text-[10px] ${active?.id === r.id ? "text-blue-100" : "text-slate-400"}`}>
                  {r.state} · {r.official ? t("dashboard", "official") : t("dashboard", "approx")}
                </span>
              </span>
            </button>
          ))}
          {isError && <p className="px-2.5 py-1 text-[11px] text-red-600">Could not load reserve outlines.</p>}
        </div>
    </div>
  );
}

export default function ForestFilter() {
  return <div className={`${PANEL} pointer-events-auto min-h-[120px] overflow-y-auto p-3`}><ForestFilterBody /></div>;
}
