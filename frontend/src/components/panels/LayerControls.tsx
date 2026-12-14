"use client";

import { Layers } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { PANEL } from "@/lib/constants";
import { useLang } from "@/components/auth/LanguageProvider";
import { useActiveFires } from "@/hooks/useActiveFires";
import { useAlerts } from "@/hooks/useAlerts";

function Toggle({ label, on, onClick, note }: { label: string; on: boolean; onClick: () => void; note?: string }) {
  return (
    <button onClick={onClick} aria-pressed={on} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-50">
      <span className="text-left">
        <span className="block text-[13px] font-medium text-slate-700">{label}</span>
        {note && <span className="block text-[10px] text-slate-400">{note}</span>}
      </span>
      <span className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors ${on ? "bg-blue-600" : "bg-slate-200"}`}>
        <span className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-[17px]" : "translate-x-[2px]"}`} />
      </span>
    </button>
  );
}

export default function LayerControls() {
  const { t } = useLang();
  const s = useAppStore();
  const fires = useActiveFires(s.firmsVisible);
  const alerts = useAlerts();

  const fireNote = !s.firmsVisible ? "NASA FIRMS" : fires.isLoading ? "Loading..." : fires.isError ? "Not available" : `${fires.data?.fires.length ?? 0} detections · NASA FIRMS`;
  const alertNote = alerts.isError ? "Not available" : `${alerts.data?.length ?? 0} recent alerts`;

  return (
    <div className="absolute bottom-6 left-4 z-30 hidden w-60 md:block">
      <div className={`${PANEL} p-3`}>
        <div className="mb-1.5 flex items-center gap-2 px-2">
          <Layers className="h-3.5 w-3.5 text-slate-400" />
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("dashboard", "layersTitle")}</p>
        </div>
        <Toggle label={t("dashboard", "heatmap")} on={s.heatmapVisible} onClick={() => s.setHeatmapVisible(!s.heatmapVisible)} note="XGBoost model · Open-Meteo weather" />
        {s.heatmapVisible && (
          <label className="flex items-center gap-2.5 px-2 pb-1.5 pt-0.5">
            <span className="text-[10px] font-medium text-slate-400">Strength</span>
            <input
              type="range" min={30} max={100} step={5}
              value={Math.round(s.heatmapOpacity * 100)}
              onChange={(e) => s.setHeatmapOpacity(Number(e.target.value) / 100)}
              aria-label="Fire risk colour strength"
              className="h-1 flex-1 cursor-pointer accent-blue-600"
            />
            <span className="w-8 text-right text-[10px] tabular-nums text-slate-500">{Math.round(s.heatmapOpacity * 100)}%</span>
          </label>
        )}
        <Toggle label={t("dashboard", "fires")} on={s.firmsVisible} onClick={() => s.setFirmsVisible(!s.firmsVisible)} note={fireNote} />
        <Toggle label={t("dashboard", "alerts")} on={s.alertsVisible} onClick={() => s.setAlertsVisible(!s.alertsVisible)} note={alertNote} />
      </div>
    </div>
  );
}
