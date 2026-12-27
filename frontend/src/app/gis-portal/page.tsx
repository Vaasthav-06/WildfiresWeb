"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, ArrowLeft, Info, Layers } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import Sidebar from "@/components/gis/Sidebar";
import InsightPanel from "@/components/gis/InsightPanel";
import FeatureCard from "@/components/gis/FeatureCard";
import { useFences, useFireHistory, useLiveFires, useOsmLayers, usePastFires } from "@/hooks/useGeofence";
import {
  DEFAULT_LAYERS, osmKind,
  type Basemap, type Detection, type LayerKey, type PastFire, type RegionLive, type Selection,
} from "@/lib/geofence";

const GisMap = dynamic(() => import("@/components/gis/GisMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-slate-800" />,
});

/** Phones/tablets: panels open over the map, so they need a way back. */
function CloseBar({ onClose, className }: { onClose: () => void; className: string }) {
  const { tx } = useLang();
  return (
    <button
      onClick={onClose}
      className={`flex w-full shrink-0 items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[12.5px] font-semibold text-slate-700 ${className}`}
    >
      <ArrowLeft className="h-4 w-4" /> {tx("Back to map")}
    </button>
  );
}

/** Message at the top of the map; on phones it sits below the two buttons. */
const PILL = "absolute left-1/2 top-3 z-[700] flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full py-1 text-[11.5px] font-medium text-white max-md:top-[60px]";

const NO_FIRES: Detection[] = [];
const NO_PAST: PastFire[] = [];

export default function GisPortalPage() {
  const { tx } = useLang();
  const fencesQ = useFences();
  const regions = useMemo(() => fencesQ.data?.regions ?? [], [fencesQ.data]);
  const [regionId, setRegionId] = useState("corbett");
  const region = regions.find((r) => r.id === regionId) ?? regions[0];

  const [days, setDays] = useState(2);
  const firesQ = useLiveFires(days);
  const historyQ = useFireHistory();
  const osmQ = useOsmLayers(region?.id ?? regionId);

  const [layers, setLayers] = useState(DEFAULT_LAYERS);
  const [basemap, setBasemap] = useState<Basemap>("satellite");
  const [year, setYear] = useState<number | null>(null);
  const pastQ = usePastFires(region?.id ?? regionId, layers.past);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lon: number; n: number } | null>(null);
  const [panel, setPanel] = useState<"none" | "left" | "right">("none"); // phones only

  const liveByRegion = useMemo(() => {
    if (!firesQ.data) return null;
    return Object.fromEntries(firesQ.data.regions.map((r) => [r.region_id, r])) as Record<string, RegionLive>;
  }, [firesQ.data]);

  const past = useMemo(() => {
    const pts = pastQ.data ?? NO_PAST;
    return year === null ? pts : pts.filter((p) => p[2].startsWith(String(year)));
  }, [pastQ.data, year]);

  const counts = useMemo(() => {
    const c: Partial<Record<LayerKey, number>> = {};
    for (const f of osmQ.data?.features ?? []) {
      const k = osmKind((f.properties ?? {}) as { layer_type?: string });
      if (k) c[k] = (c[k] ?? 0) + 1;
    }
    if (region) c.fences = region.zones.features.length;
    if (firesQ.data && region) c.live = firesQ.data.detections.filter((d) => d.region_id === region.id).length;
    if (pastQ.data) c.past = past.length;
    return c;
  }, [osmQ.data, region, firesQ.data, pastQ.data, past.length]);

  const toggle = useCallback((k: LayerKey) => setLayers((l) => ({ ...l, [k]: !l[k] })), []);

  const [fitKey, setFitKey] = useState(0);
  const pickRegion = useCallback((id: string) => {
    setRegionId(id);
    setFitKey((k) => k + 1);
    setSelection(null);
    setYear(null);
    setPanel("none");
  }, []);

  const pickFire = useCallback((d: Detection) => {
    setSelection({ kind: "fire", d });
    setFocus((f) => ({ lat: d.lat, lon: d.lon, n: (f?.n ?? 0) + 1 }));
    setPanel("none");
  }, []);

  const pickYear = useCallback((y: number | null) => {
    setYear(y);
    if (y !== null) setLayers((l) => (l.past ? l : { ...l, past: true }));
  }, []);

  // Escape closes the card first, then an open panel (phones and tablets).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selection) setSelection(null);
      else setPanel("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection]);

  const selectedFireId = selection?.kind === "fire" ? selection.d.id : null;

  if (fencesQ.isError) {
    return (
      <div className="flex h-[calc(100dvh-65px)] items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm rounded-xl bg-white p-5 text-center shadow ring-1 ring-slate-200">
          <AlertTriangle className="mx-auto h-6 w-6 text-red-500" />
          <p className="mt-2 text-[14px] font-semibold text-slate-900">{tx("Cannot load the geo-fences")}</p>
          <p className="mt-1 text-[12.5px] text-slate-500">{tx((fencesQ.error as Error).message)}</p>
          <button onClick={() => fencesQ.refetch()} className="mt-3 rounded-lg bg-slate-900 px-4 py-1.5 text-[12.5px] font-semibold text-white">{tx("Try again")}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-[calc(100dvh-65px)] overflow-clip bg-slate-100">
      <aside
        className={`flex w-[290px] shrink-0 flex-col border-r border-slate-200 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-[800] max-lg:shadow-2xl ${
          panel === "left" ? "" : "max-lg:hidden"
        }`}
      >
        <CloseBar onClose={() => setPanel("none")} className="lg:hidden" />
        {region ? (
          <Sidebar
            regions={regions}
            regionId={region.id}
            onRegion={pickRegion}
            live={liveByRegion}
            liveError={firesQ.isError}
            history={historyQ.data}
            layers={layers}
            onToggle={toggle}
            counts={counts}
            basemap={basemap}
            onBasemap={setBasemap}
          />
        ) : (
          <div className="flex-1 animate-pulse bg-white" />
        )}
      </aside>

      {/* isolate: the map's zoom buttons and scale stay below the open panels */}
      <main className="relative isolate min-w-0 flex-1">
        <GisMap
          fences={regions}
          regionId={region?.id ?? regionId}
          fitKey={fitKey}
          layers={layers}
          basemap={basemap}
          live={firesQ.data?.detections ?? NO_FIRES}
          past={layers.past ? past : NO_PAST}
          osm={osmQ.data}
          selection={selection}
          focus={focus}
          onSelect={setSelection}
        />

        <div className="absolute left-3 top-3 z-[700] flex gap-2 lg:hidden">
          <button
            onClick={() => setPanel(panel === "left" ? "none" : "left")}
            className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[12px] font-semibold text-slate-700 shadow ring-1 ring-slate-200"
          >
            <Layers className="h-4 w-4" /> {tx("Areas & layers")}
          </button>
        </div>
        <div className="absolute right-3 top-3 z-[700] xl:hidden">
          <button
            onClick={() => setPanel(panel === "right" ? "none" : "right")}
            className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[12px] font-semibold text-slate-700 shadow ring-1 ring-slate-200"
          >
            <Info className="h-4 w-4" /> {tx("Fires & details")}
          </button>
        </div>

        {layers.past && pastQ.isFetching && (
          <div className={`${PILL} bg-slate-900/85 px-3`}>
            {tx("Loading past fires…")}
          </div>
        )}
        {layers.past && pastQ.isError && !pastQ.isFetching && (
          <div role="alert" className={`${PILL} bg-red-700 pl-3 pr-1`}>
            {tx("Could not load past fires")}
            <button onClick={() => pastQ.refetch()} className="rounded-full bg-white/20 px-2 py-0.5 hover:bg-white/30">{tx("Try again")}</button>
          </div>
        )}
        {layers.past && year !== null && pastQ.data && !pastQ.isFetching && (
          <div className={`${PILL} bg-slate-900/85 pl-3 pr-1`}>
            {tx("Past fires in")} {year}: {past.length.toLocaleString("en-IN")}
            <button onClick={() => setYear(null)} className="rounded-full bg-white/15 px-2 py-0.5 hover:bg-white/25">{tx("All years")}</button>
          </div>
        )}

        {selection && (
          <div className="absolute bottom-10 left-1/2 z-[750] -translate-x-1/2 max-sm:bottom-24">
            <FeatureCard selection={selection} onClose={() => setSelection(null)} />
          </div>
        )}
      </main>

      <aside
        className={`flex w-[340px] shrink-0 flex-col border-l border-slate-200 max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-[800] max-xl:shadow-2xl max-sm:w-full ${
          panel === "right" ? "" : "max-xl:hidden"
        }`}
      >
        <CloseBar onClose={() => setPanel("none")} className="xl:hidden" />
        {region ? (
          <InsightPanel
            region={region}
            fires={firesQ.data}
            firesLoading={firesQ.isLoading}
            firesFetching={firesQ.isFetching}
            firesError={firesQ.isError ? (firesQ.error as Error).message : null}
            days={days}
            onDays={setDays}
            onRefresh={() => firesQ.refetch()}
            selectedId={selectedFireId}
            onPickFire={pickFire}
            history={historyQ.data} onHistoryRetry={historyQ.isError ? () => historyQ.refetch() : undefined}
            year={year}
            onYear={pickYear}
          />
        ) : (
          <div className="flex-1 animate-pulse bg-white" />
        )}
      </aside>
    </div>
  );
}
