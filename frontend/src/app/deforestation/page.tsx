"use client";

import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Crosshair, Square, Trees, X } from "lucide-react";
import { api } from "@/lib/constants";
import { useLang } from "@/components/auth/LanguageProvider";
import EnglishNote from "@/components/ui/english-note";
import PdfButton from "@/components/ui/pdf-button";
import { useAreaAnalysis, useVegetationZones } from "@/hooks/useDeforestation";
import ZoneList from "@/components/deforestation/ZoneList";
import DetailPanel, { type PanelData } from "@/components/deforestation/DetailPanel";
import { fmtArea, type AreaResult, type Bounds, type Zone } from "@/lib/deforestation";

const VegetationMap = dynamic(() => import("@/components/deforestation/VegetationMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-slate-800" />,
});

function zonePanel(z: Zone, method: PanelData["method"], lang: string): PanelData {
  const notes: string[] = [];
  if (!z.official_boundary)
    notes.push("This is an approximate study rectangle, not an official boundary (none is published in OpenStreetMap).");
  if (z.summary.missing_years.length) notes.push(`No clear images for: ${z.summary.missing_years.join(", ")}.`);
  return {
    title: z.name,
    subtitle: [z.state, z.area_ha ? fmtArea(z.area_ha) : null].filter(Boolean).join(" · "),
    tags: [z.official_boundary ? "OpenStreetMap outline" : "Approximate boundary", `${z.summary.years_measured} seasons measured`],
    yearly: z.yearly,
    summary: z.summary,
    method,
    browserUrl: z.browser_url,
    reportUrl: api(`/api/v1/reports/deforestation?zone_id=${z.id}&lang=${lang}`),
    notes,
  };
}

function areaPanel(a: AreaResult): PanelData {
  const notes: string[] = [];
  if (a.missing_years.length) notes.push(`No clear images for: ${a.missing_years.join(", ")}.`);
  if (a.summary.last_ndvi < 0.2)
    notes.push("Most of this area has low NDVI (water, bare ground, sand or built-up land), so changes here say little about forest.");
  const lowClear = a.yearly.filter((p) => p.clear_pct != null && p.clear_pct < 80).map((p) => p.year);
  if (lowClear.length) notes.push(`Less than 80% of the area had a cloud-free image in: ${lowClear.join(", ")}. Those values are less reliable.`);
  return {
    title: "Drawn area",
    subtitle: `${a.area_km2.toLocaleString("en-IN")} km² · ${a.bounds.south.toFixed(3)}°N, ${a.bounds.west.toFixed(3)}°E`,
    tags: [
      "Live Sentinel-2 measurement",
      `~${a.pixel_size_m} m pixels`,
      ...(a.overlapping_zones.length ? [`Overlaps ${a.overlapping_zones.join(", ")}`] : []),
    ],
    yearly: a.yearly,
    summary: a.summary,
    method: a.method,
    browserUrl: a.browser_url,
    notes,
  };
}

export default function DeforestationPage() {
  const { lang, t, tx } = useLang();
  const zonesQ = useVegetationZones();
  const areaM = useAreaAnalysis();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [area, setArea] = useState<Bounds | null>(null);
  const [drawMode, setDrawMode] = useState(false);

  const zones = useMemo(() => zonesQ.data?.zones ?? [], [zonesQ.data]);
  const selectedZone = zones.find((z) => z.id === selectedId) ?? null;
  const { reset: resetArea, mutate: measureArea } = areaM;

  const selectZone = useCallback((id: number) => {
    setDrawMode(false);
    setSelectedId(id);
    setArea(null);
    resetArea();
  }, [resetArea]);

  const onAreaDrawn = useCallback((b: Bounds) => {
    setDrawMode(false);
    setSelectedId(null);
    setArea(b);
    measureArea(b);
  }, [measureArea]);

  const closePanel = useCallback(() => { setSelectedId(null); setArea(null); resetArea(); }, [resetArea]);
  const toggleDraw = () => {
    if (!drawMode) closePanel();
    setDrawMode(!drawMode);
  };

  let panel: React.ReactNode = null;
  if (selectedZone && zonesQ.data) {
    panel = <DetailPanel state="ready" data={zonePanel(selectedZone, zonesQ.data.method, lang)} onClose={closePanel} />;
  } else if (area) {
    if (areaM.isPending) panel = <DetailPanel state="loading" title={tx("Drawn area")} onClose={closePanel} />;
    else if (areaM.isError)
      panel = <DetailPanel state="error" title={tx("Drawn area")} message={tx(areaM.error.message)} onRetry={() => measureArea(area)} onClose={closePanel} />;
    else if (areaM.data) panel = <DetailPanel state="ready" data={areaPanel(areaM.data)} onClose={closePanel} />;
  }

  return (
    <div className="relative h-[calc(100dvh-65px)] w-full overflow-clip">
      <VegetationMap
        zones={zones}
        selectedId={selectedId}
        area={area}
        drawMode={drawMode}
        onZoneClick={selectZone}
        onAreaDrawn={onAreaDrawn}
        onDrawCancel={() => setDrawMode(false)}
      />

      {/* Top bar, then the monitored-areas card below it (one column, so they never overlap) */}
      <div className={`pointer-events-none absolute bottom-4 left-4 right-4 top-4 z-10 flex flex-col items-start gap-2 ${panel ? "sm:right-[456px]" : ""}`}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl bg-white/95 px-4 py-2.5 shadow-xl shadow-slate-900/10 ring-1 ring-slate-200/80 backdrop-blur">
          <Trees className="h-5 w-5 text-emerald-600" />
          <div>
            <h1 className="text-[14.5px] font-bold leading-tight text-slate-900">{t("deforestation", "title")}</h1>
            <p className="hidden text-[11.5px] text-slate-500 md:block">{t("deforestation", "subtitle")}</p>
            <EnglishNote />
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-2xl bg-white/95 p-1.5 shadow-xl shadow-slate-900/10 ring-1 ring-slate-200/80 backdrop-blur">
          <button
            onClick={toggleDraw}
            aria-pressed={drawMode}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-colors ${drawMode ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            <Square className="h-4 w-4" />
            {drawMode ? t("deforestation", "drawing") : t("deforestation", "drawArea")}
          </button>
          {area && !drawMode && (
            <button onClick={closePanel} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-100">
              <X className="h-4 w-4" /> {tx("Clear")}
            </button>
          )}
          <PdfButton url={api(`/api/v1/reports/deforestation?lang=${lang}`)} filename="vegetation_trend_report.pdf"
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-70">
            {t("deforestation", "report")}
          </PdfButton>
        </div>
      </div>
      <ZoneList
        zones={zones}
        status={zonesQ.status}
        error={zonesQ.error?.message}
        selectedId={selectedId}
        onSelect={selectZone}
        onRetry={() => zonesQ.refetch()}
      />
      </div>

      {drawMode && (
        <div role="status" className="absolute bottom-28 left-1/2 z-10 w-max max-w-[90%] sm:bottom-6 -translate-x-1/2 rounded-xl bg-blue-600 px-4 py-2.5 text-center text-[13px] font-semibold text-white shadow-xl animate-in fade-in">
          <Crosshair className="-mt-0.5 mr-1.5 inline h-4 w-4" />
          {tx("Drag on the map to draw a rectangle (1–10,000 km²).")} <span className="hidden sm:inline">{tx("Press Esc to cancel.")}</span>
        </div>
      )}

      {panel}
    </div>
  );
}
