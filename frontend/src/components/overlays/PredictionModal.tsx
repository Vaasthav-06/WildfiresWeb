"use client";

import { useEffect, useMemo } from "react";
import { useAppStore } from "@/stores/appStore";
import { useHeatmap } from "@/hooks/useHeatmap";
import { usePrediction } from "@/hooks/usePrediction";
import { PANEL } from "@/lib/constants";
import { fmtIST } from "@/lib/geofence";
import { riskBand } from "@/lib/risk";
import { useLang } from "@/components/auth/LanguageProvider";
import { m as motion, AnimatePresence } from "framer-motion";
import { X, Thermometer, Droplets, Wind, MapPin, MapPinOff, Activity } from "lucide-react";

function findNearest(lat: number, lon: number, points: Array<{ lat: number; lon: number; risk: number }>) {
  let best = points[0];
  let bestDist = Infinity;
  for (const p of points) {
    const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
    if (d < bestDist) { bestDist = d; best = p; }
  }
  return { point: best, distDeg: Math.sqrt(bestDist) };
}

export default function PredictionModal() {
  const selectedPoint = useAppStore((s) => s.selectedPoint);
  const predictionMode = useAppStore((s) => s.predictionMode);
  const { data: heatmap } = useHeatmap();
  const { data: weather, error: predictionError } = usePrediction(selectedPoint?.lat ?? null, selectedPoint?.lon ?? null);
  const { lang, tx } = useLang();
  const open = predictionMode && selectedPoint !== null;

  const closeModal = () => {
    useAppStore.setState({ predictionMode: false, selectedPoint: null });
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") useAppStore.setState({ predictionMode: false, selectedPoint: null }); };
    window.addEventListener("keydown", onKey, true); // first in line: Leaflet keeps the key once a popup was open
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  // Nearest heatmap cell, shown only as a small note (and only if one is close to the point).
  const nearest = useMemo(() => {
    if (!selectedPoint || !heatmap?.points?.length) return null;
    const r = findNearest(selectedPoint.lat, selectedPoint.lon, heatmap.points);
    return r.distDeg > 1.0 ? null : r.point;
  }, [selectedPoint, heatmap]);

  // Risk comes from the model's prediction for this exact point (/predict), not the nearest heatmap cell.
  const modelRisk: number | null = typeof weather?.wildfire_risk === "number" ? weather.wildfire_risk : null;
  const risk = modelRisk ?? 0;
  const band = riskBand(risk);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/10 backdrop-blur-sm"
          onClick={closeModal}
        >
          <motion.div
            initial={{ scale: 0.96, y: 8 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            role="dialog"
            aria-modal="true"
            aria-label={tx("Point Analysis")}
            className={`${PANEL} relative w-80 max-w-[calc(100vw-2rem)] p-5`}
            onClick={(e) => e.stopPropagation()}
          >
            <button onClick={closeModal} aria-label={tx("Close")} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600">
              <X className="h-4 w-4" />
            </button>

            <p className="mb-4 text-[11px] font-bold uppercase tracking-widest text-slate-500">{tx("Point Analysis")}</p>

            {predictionError ? (
              <div role="alert" className="rounded-lg bg-red-50 px-3 py-3 text-[12px] text-red-700">
                {tx(predictionError.message)}
              </div>
            ) : weather?.outside_area ? (
              <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
                <div className="rounded-full bg-slate-100 p-3">
                  <MapPinOff className="h-6 w-6 text-slate-600" />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-slate-800">{tx("Outside the mapped area")}</h3>
                  <p className="mt-1 text-[12px] text-slate-500">{tx("The model covers mainland India only. Pick a point inside the outline.")}</p>
                </div>
              </div>
            ) : weather?.water_body ? (
              <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
                <div className="rounded-full bg-blue-100 p-3">
                  <Droplets className="h-6 w-6 text-blue-600" />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-slate-800">{tx("Water Body Detected")}</h3>
                  <p className="mt-1 text-[12px] text-slate-500">{tx("Fire predictions are disabled for coordinates located over water.")}</p>
                </div>
              </div>
            ) : modelRisk === null ? (
              <div className="flex justify-center py-8">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
              </div>
            ) : null}

            {modelRisk !== null && !predictionError && !weather?.water_body && !weather?.outside_area && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[13px] text-slate-500">
                  <MapPin className="h-3.5 w-3.5" />
                  <span className="font-mono text-slate-700">
                    {selectedPoint!.lat.toFixed(4)}, {selectedPoint!.lon.toFixed(4)}
                  </span>
                </div>

                {weather && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-slate-50 p-3 text-center">
                      <Thermometer className="mx-auto mb-1 h-3.5 w-3.5 text-orange-500" />
                      <div className="text-[13px] font-semibold text-slate-800">{weather.temperature}°C</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3 text-center">
                      <Droplets className="mx-auto mb-1 h-3.5 w-3.5 text-blue-500" />
                      <div className="text-[13px] font-semibold text-slate-800">{weather.humidity}%</div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3 text-center">
                      <Wind className="mx-auto mb-1 h-3.5 w-3.5 text-cyan-500" />
                      <div className="text-[13px] font-semibold text-slate-800">{weather.wind} m/s</div>
                    </div>
                  </div>
                )}

                <div className="rounded-lg bg-slate-50 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[13px] text-slate-500">{tx("Fire risk score")}</span>
                    <span className="text-[13px] font-semibold text-slate-700">{lang === "hi" ? band.labelHi : band.label}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-2 flex-1 rounded-full bg-slate-200">
                      <div
                        className="h-2 rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, risk)}%`,
                          backgroundColor: band.color,
                        }}
                      />
                    </div>
                    <span className="text-[13px] font-bold tabular-nums" style={{ color: band.color }}>
                      {risk.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-lg bg-blue-50 p-3">
                  <Activity className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span className="text-[12px] text-blue-700">
                    Model score for this spot (0.1° cell) from Open-Meteo weather{weather?.weather_time && <> of {fmtIST(weather.weather_time)}</>}. Not the exact chance of a fire.
                    {nearest && <> The 0.5° map cell here shows {nearest.risk.toFixed(1)}%.</>}
                  </span>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
