"use client";

import { CloudSun, Droplets, Gauge, Thermometer, Waves, Wind } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { fmtIST } from "@/lib/geofence";
import type { RegionAnalysisResponse } from "@/lib/regionTypes";
import { DarkCard } from "./DarkCard";

const ITEMS = [
  { key: "temperature", label: "Temperature", unit: "°C", icon: Thermometer, color: "text-orange-400" },
  { key: "humidity", label: "Humidity", unit: "%", icon: Droplets, color: "text-sky-400" },
  { key: "wind", label: "Wind", unit: "m/s", icon: Wind, color: "text-cyan-300" },
  { key: "vpd", label: "VPD", unit: "kPa", icon: Gauge, color: "text-rose-400" },
  { key: "svp", label: "SVP", unit: "kPa", icon: Waves, color: "text-indigo-300" },
] as const;

const LINK = "underline decoration-slate-500 underline-offset-2 hover:text-slate-200";

export default function WeatherPanel({ weather }: { weather: RegionAnalysisResponse["weather"] }) {
  const { tx } = useLang();
  return (
    <DarkCard title={tx("Weather used")} icon={CloudSun}>
      <dl className="grid grid-cols-3 gap-2">
        {ITEMS.map(({ key, label, unit, icon: Icon, color }) => (
          <div key={key} className="rounded-lg bg-slate-900/60 px-2.5 py-2">
            <dt className="flex items-center gap-1 text-[10.5px] text-slate-400"><Icon className={`h-3 w-3 ${color}`} />{tx(label)}</dt>
            <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-slate-100">
              {typeof weather[key] === "number" ? weather[key].toFixed(1) : "–"}<span className="ml-0.5 text-[10.5px] font-normal text-slate-400">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
        {weather.time && <><b className="font-semibold text-slate-300">{fmtIST(weather.time)}</b>, the hour of the day the model was trained on. </>}
        Source: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className={LINK}>Open-Meteo</a>{" "}
        (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className={LINK}>CC BY 4.0</a>).
        VPD (how dry the air is) and SVP are calculated from them.
      </p>
    </DarkCard>
  );
}
