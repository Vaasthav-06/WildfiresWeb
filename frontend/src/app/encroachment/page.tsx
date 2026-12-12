"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useEncroachmentAnalysis, useEncroachmentRegions, usePointInfo } from "@/hooks/useEncroachment";
import Toolbar from "@/components/encroachment/Toolbar";
import ResultsPanel from "@/components/encroachment/ResultsPanel";
import LayerPanel from "@/components/encroachment/LayerPanel";
import { PatchCard, PointCard } from "@/components/encroachment/InfoCard";
import { DEFAULT_FILTERS, applyFilters, ha, type Filters, type Overlay, type Patch } from "@/lib/encroachment";

const ChangeMap = dynamic(() => import("@/components/encroachment/ChangeMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-slate-800" />,
});

const NO_PATCHES: Patch[] = [];

/** Draggable divider for the before/after comparison. */
function SwipeHandle({ value, onChange, before, after }: { value: number; onChange: (v: number) => void; before: number; after: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (clientX: number) => {
    const box = ref.current?.parentElement?.getBoundingClientRect();
    if (box) onChange(Math.min(0.97, Math.max(0.03, (clientX - box.left) / box.width)));
  };
  return (
    <div ref={ref} className="pointer-events-none absolute inset-y-0 z-[5]" style={{ left: `${value * 100}%` }}>
      <div className="absolute inset-y-0 -left-px w-0.5 bg-white shadow-[0_0_6px_rgba(0,0,0,.6)]" />
      <div
        role="slider"
        aria-label="Before and after divider"
        aria-valuenow={Math.round(value * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") onChange(Math.max(0.03, value - 0.03)); if (e.key === "ArrowRight") onChange(Math.min(0.97, value + 0.03)); }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e.clientX); }}
        className="pointer-events-auto absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none select-none items-center gap-1 rounded-full bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-800 shadow-lg ring-1 ring-slate-300"
      >
        <span>◀ {before}</span><span className="text-slate-300">|</span><span>{after} ▶</span>
      </div>
    </div>
  );
}

export default function EncroachmentPage() {
  const regionsQ = useEncroachmentRegions();
  const regions = useMemo(() => regionsQ.data?.regions ?? [], [regionsQ.data]);
  const [regionId, setRegionId] = useState<string | null>(null);
  const region = regions.find((r) => r.id === regionId) ?? regions[0] ?? null;
  const years = region?.years.map((y) => y.year) ?? [];
  const [pair, setPair] = useState<{ region: string; before: number; after: number } | null>(null);
  const before = pair && pair.region === region?.id ? pair.before : years[0] ?? null;
  const after = pair && pair.region === region?.id ? pair.after : years[years.length - 1] ?? null;

  const [overlay, setOverlay] = useState<Overlay>({ kind: "delta", index: "ndvi" });
  const [opacity, setOpacity] = useState(0.75);
  const [swipe, setSwipe] = useState<number | null>(null);
  const [showPatches, setShowPatches] = useState(true);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);

  const analysisQ = useEncroachmentAnalysis(region?.id ?? null, before, after);
  const a = analysisQ.data;
  const all = a?.features.features ?? NO_PATCHES;
  const visible = useMemo(() => applyFilters(all, filters), [all, filters]);
  const selected = selectedId ? all.find((f) => f.properties.id === selectedId)?.properties ?? null : null;
  const pointQ = usePointInfo(region?.id ?? null, before, after, point);

  const resetSelection = () => { setSelectedId(null); setPoint(null); };
  const chooseRegion = (id: string) => { setRegionId(id); setPair(null); setSwipe(null); resetSelection(); };
  const chooseYears = (b: number, af: number) => { if (region && b < af) { setPair({ region: region.id, before: b, after: af }); resetSelection(); } };
  const selectPatch = useCallback((id: string) => { setSelectedId(id); setPoint(null); }, []);
  const focusPatch = useCallback((id: string) => { setSelectedId(id); setPoint(null); setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 })); }, []);
  const clickMap = useCallback((lat: number, lon: number) => { setSelectedId(null); setPoint({ lat, lon }); }, []);

  const swipeAllowed = overlay.kind === "index" || overlay.kind === "landcover";
  const swipeShown = swipe !== null && swipeAllowed;
  const status = regionsQ.isError ? "Could not load the reserves."
    : analysisQ.isFetching ? "Analysing…"
    : analysisQ.isError ? "Analysis failed"
    : a ? `${ha(a.summary.loss_inside_ha)} forest loss inside, ${a.summary.loss_patches_inside.toLocaleString("en-IN")} patches`
    : "";

  return (
    <div className="relative h-[calc(100dvh-65px)] w-full overflow-clip bg-slate-900">
      <ChangeMap
        region={region}
        before={before}
        after={after}
        overlay={overlay}
        opacity={opacity}
        swipe={swipeShown ? swipe : null}
        analysed={!!a && !analysisQ.isFetching}
        tileVersion={regionsQ.data?.legend.tile_version ?? "0"}
        analysisVersion={a?.version ?? "0"}
        patches={visible}
        showPatches={showPatches}
        selectedId={selectedId}
        focus={focus}
        point={point}
        onPatchClick={selectPatch}
        onMapClick={clickMap}
      />

      {swipeShown && before !== null && after !== null && (
        <SwipeHandle value={swipe!} onChange={setSwipe} before={before} after={after} />
      )}

      <div className="pointer-events-none absolute inset-4 z-10 flex flex-col gap-2">
        <div className="flex">
          <Toolbar
            regions={regions}
            region={region}
            before={before}
            after={after}
            status={status}
            busy={regionsQ.isPending || analysisQ.isFetching}
            onRegion={chooseRegion}
            onBefore={(y) => after !== null && chooseYears(y, after)}
            onAfter={(y) => before !== null && chooseYears(before, y)}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:justify-between">
          <div className="order-2 flex min-h-0 max-h-full max-w-full sm:order-1">
            <ResultsPanel
              regionId={region?.id ?? null}
              analysis={a}
              status={regionsQ.isError ? "error" : analysisQ.status}
              fetching={analysisQ.isFetching && !!a}
              error={regionsQ.error?.message ?? analysisQ.error?.message}
              onRetry={() => (regionsQ.isError ? regionsQ.refetch() : analysisQ.refetch())}
              filters={filters}
              onFilters={setFilters}
              visible={visible}
              selectedId={selectedId}
              onSelect={focusPatch}
            />
          </div>
          <div className="order-1 sm:order-2">
            <LayerPanel
              overlay={overlay}
              onOverlay={setOverlay}
              opacity={opacity}
              onOpacity={setOpacity}
              swipe={swipeShown}
              onSwipe={(on) => setSwipe(on ? 0.5 : null)}
              showPatches={showPatches}
              onShowPatches={setShowPatches}
              legend={regionsQ.data?.legend}
              before={before}
              after={after}
              analysed={!!a}
            />
          </div>
        </div>
      </div>

      {(selected || point) && before !== null && after !== null && (
        <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex justify-center sm:inset-x-auto sm:right-20">
          {selected ? (
            <PatchCard p={selected} before={before} after={after} onClose={() => setSelectedId(null)} />
          ) : point ? (
            <PointCard at={point} info={pointQ.data} loading={pointQ.isFetching} error={pointQ.error?.message} before={before} after={after} onClose={() => setPoint(null)} />
          ) : null}
        </div>
      )}
    </div>
  );
}
