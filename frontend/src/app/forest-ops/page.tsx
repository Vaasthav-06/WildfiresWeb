"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, AlertTriangle, BellRing, ChevronLeft, ChevronRight, Flame, Info, Layers, MapPin, Shield, Trees, X,
} from "lucide-react";
import { REGIONS, getRegion } from "@/lib/regions";
import { riskBand } from "@/lib/risk";
import { ZONE_COLORS, fmtIST, timeAgo } from "@/lib/geofence";
import { useAlerts, useAlertSummary, type Alert, type ZoneSummary } from "@/hooks/useAlerts";
import { useRegionAnalysis } from "@/hooks/useRegionAnalysis";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useLang } from "@/components/auth/LanguageProvider";
import { useAppStore } from "@/stores/appStore";
import EnglishNote from "@/components/ui/english-note";
import PredictionModal from "@/components/overlays/PredictionModal";
import RiskCard from "@/components/region-analysis/RiskCard";
import WeatherPanel from "@/components/region-analysis/WeatherPanel";
import WeatherNotes from "@/components/region-analysis/WeatherNotes";
import ModelInfo from "@/components/region-analysis/ModelInfo";
import { DarkCard } from "@/components/region-analysis/DarkCard";
import { ErrorState, Skeleton } from "@/components/region-analysis/LoadingStates";
import { PLACE_COLOR } from "@/components/region-analysis/placeColors";
import type { MapFeature, OverlayKey } from "@/components/gis-portal/GISPortalMap";

const GISPortalMap = dynamic(() => import("@/components/gis-portal/GISPortalMap"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-slate-900" />,
});

type Tab = "analysis" | "alerts" | "layers";

const LAYERS: { key: OverlayKey; label: string; color: string }[] = [
  { key: "outlines", label: "Reserve outlines", color: ZONE_COLORS.national_park.line },
  { key: "tiger", label: "Tiger reserve area", color: ZONE_COLORS.tiger_reserve.line },
  { key: "water", label: "Rivers & lakes", color: "#38BDF8" },
  { key: "roads", label: "Roads", color: "#FDE68A" },
  { key: "places", label: "Villages & places", color: PLACE_COLOR.village },
  { key: "alerts", label: "Fires inside reserves (24 h)", color: "#DC2626" },
];
const ALL = (on: boolean) => Object.fromEntries(LAYERS.map((l) => [l.key, on])) as Record<OverlayKey, boolean>;

const MAP_KEY = [
  { label: "National park", c: ZONE_COLORS.national_park, dashed: false },
  { label: "Tiger reserve", c: ZONE_COLORS.tiger_reserve, dashed: true },
  { label: "Study area (approximate)", c: ZONE_COLORS.study_area, dashed: true },
];

const PLACE_KEY = [
  { label: "Villages", color: PLACE_COLOR.village },
  { label: "Police & public offices", color: PLACE_COLOR.office },
  { label: "Named places", color: PLACE_COLOR.place },
];

const STATUS: Record<ZoneSummary["status"], { label: string; dot: string }> = {
  safe: { label: "No fires seen", dot: "bg-emerald-500" },
  watch: { label: "Watch", dot: "bg-amber-500" },
  active: { label: "Active", dot: "bg-red-500" },
  unknown: { label: "Unknown", dot: "bg-slate-500" },
};
const CONFIDENCE: Record<string, { label: string; cls: string }> = {
  h: { label: "High", cls: "bg-red-500/20 text-red-300" },
  n: { label: "Nominal", cls: "bg-orange-500/20 text-orange-300" },
  l: { label: "Low", cls: "bg-amber-500/20 text-amber-300" },
};
const NO_ALERTS: Alert[] = [];
const FLOAT = "rounded-xl bg-slate-900/90 shadow-xl ring-1 ring-white/10 backdrop-blur-md";

const power = (a: Alert) => (a.frp_reported === false ? "fire power not reported" : `${a.frp.toFixed(1)} MW`);

export default function ReserveRiskPage() {
  const { lang, tx } = useLang();
  const isMobile = useIsMobile();
  const [regionId, setRegionId] = useState("corbett");
  const [tab, setTab] = useState<Tab>("analysis");
  const [sidebarPref, setSidebar] = useState<boolean | null>(null);
  const [infoPref, setInfo] = useState<boolean | null>(null);
  const sidebar = sidebarPref ?? !isMobile; // panels cover the map on phones: closed there by default
  const info = infoPref ?? !isMobile;
  const [layers, setLayers] = useState(() => ALL(true));
  const [feature, setFeature] = useState<MapFeature | null>(null);
  const [alert, setAlert] = useState<Alert | null>(null);

  const alertsQ = useAlerts();
  const summaryQ = useAlertSummary();
  const analysisQ = useRegionAnalysis(regionId);
  const region = getRegion(regionId);
  const analysis = analysisQ.data;
  const alerts = alertsQ.isError ? NO_ALERTS : alertsQ.data?.alerts ?? NO_ALERTS;
  const total = alertsQ.isError ? null : alertsQ.data?.total ?? null; // null = not known (loading or NASA down)

  const picked = useAppStore((s) => s.selectedPoint);
  const scored = useMemo(
    () => (picked ? { lat: picked.lat, lon: picked.lon } : tab === "analysis" && region ? region.scorePoint : null),
    [picked, tab, region],
  );
  const flyTo = useMemo(() => (alert ? { lat: alert.lat, lon: alert.lon } : null), [alert]);

  // A point picked here must not stay open on the Fire Risk Map (both pages share this state).
  const clearPoint = useCallback(() => useAppStore.setState({ predictionMode: false, selectedPoint: null }), []);
  useEffect(() => { clearPoint(); return clearPoint; }, [clearPoint]);

  const closeFeature = useCallback(() => { setFeature(null); setAlert(null); }, []);
  const openRegion = (id: string) => {
    clearPoint(); closeFeature(); setRegionId(id);
    if (isMobile) setSidebar(false); // the panel covers the map there
  };
  const openTab = (t: Tab) => { if (t !== "analysis") clearPoint(); setFeature(null); setTab(t); };

  // Analysis tab: a map click scores that point. Other tabs: a click on a feature shows its card.
  const onMapClick = useCallback((lat: number, lon: number) => {
    if (tab === "analysis") useAppStore.setState({ predictionMode: true, selectedPoint: { lat, lon } });
  }, [tab]);
  const onFeatureClick = useCallback((f: MapFeature) => { if (tab !== "analysis") setFeature(f); }, [tab]);
  const onAlertClick = useCallback((a: Alert) => {
    if (getRegion(a.zone_id)) setRegionId(a.zone_id); // name, score and layers must belong to the reserve on the map
    setAlert(a);
    setFeature({ tag: "Fire seen by satellite", name: a.zone_name, detail: `${fmtIST(a.detected_at)} · ${power(a)}` });
    if (isMobile) setSidebar(false);
  }, [isMobile]);

  // Escape closes the side panel on phones (it lies on top), else the feature card. The point card closes itself.
  const panelOverMap = isMobile && sidebar;
  useEffect(() => {
    if (picked || (!feature && !panelOverMap)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (panelOverMap) setSidebar(false); else closeFeature();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [picked, feature, panelOverMap, closeFeature]);

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "analysis", label: "Analysis", icon: Activity },
    { id: "alerts", label: "Alerts", icon: BellRing },
    { id: "layers", label: "Map layers", icon: Layers },
  ];
  const band = analysis ? riskBand(analysis.risk.probability) : null;

  return (
    <div className="relative flex h-[calc(100dvh-65px)] overflow-hidden bg-slate-950">
      {sidebar && (
        <aside className="flex w-[340px] max-w-[calc(100vw-56px)] shrink-0 flex-col border-r border-slate-800 bg-[#0C1220] max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:shadow-2xl">
          <div className="relative border-b border-slate-800 px-4 pb-3 pt-4">
            <button onClick={() => setSidebar(false)} aria-label={tx("Close")}
              className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white md:hidden">
              <X className="h-5 w-5" />
            </button>
            <h1 className="pr-10 text-[16px] font-bold tracking-tight text-white">{tx("Reserve Risk Analysis")}</h1>
            <p className="mt-0.5 text-[12px] leading-snug text-slate-400">{tx("Model fire risk, weather and map layers per reserve")}</p>
            <EnglishNote className="mt-1 !text-slate-400" />
            <h2 className="mb-1.5 mt-3.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Monitored areas")}</h2>
            <ul className="space-y-0.5">
              {REGIONS.map((r) => {
                const on = r.id === regionId;
                return (
                  <li key={r.id}>
                    <button onClick={() => openRegion(r.id)} aria-pressed={on}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors ${on ? "bg-emerald-600/20 ring-1 ring-emerald-500/40" : "hover:bg-slate-800/70"}`}>
                      <Trees className={`h-3.5 w-3.5 shrink-0 ${on ? "text-emerald-400" : "text-slate-500"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[12.5px] font-semibold ${on ? "text-white" : "text-slate-300"}`}>{r.name}</span>
                        <span className="block truncate text-[11px] text-slate-400">{r.state} · {r.area_sq_km} km²{r.official ? "" : " · approx."}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex border-b border-slate-800 px-2" role="tablist">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => openTab(id)}
                className={`-mb-px flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-1 py-2.5 text-[12px] font-semibold transition-colors ${tab === id ? "border-emerald-500 text-white" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
                <Icon className="h-3.5 w-3.5" />{tx(label)}
                {id === "alerts" && !!total && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{total}</span>}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" role="tabpanel">
            {tab === "analysis" && (
              <div className="space-y-4">
                <p className="flex items-start gap-2 text-[12px] leading-snug text-slate-300">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />{tx("Click any point on the map to score that spot.")}
                </p>
                {analysisQ.isPending && <Skeleton />}
                {analysisQ.isError && !analysis && (
                  <ErrorState title={tx("Could not load the analysis")} message={tx((analysisQ.error as Error).message)} onRetry={() => analysisQ.refetch()} />
                )}
                {analysis && (
                  <>
                    <RiskCard probability={analysis.risk.probability} point={analysis.coordinates} />
                    <WeatherPanel weather={analysis.weather} />
                    <WeatherNotes items={analysis.feature_importance} />
                    <ModelInfo model={analysis.model} updated={analysis.last_updated} />
                  </>
                )}
              </div>
            )}

            {tab === "alerts" && (
              <div className="space-y-4">
                {alertsQ.isPending && <p role="status" className="py-8 text-center text-[13px] text-slate-400">{tx("Loading alerts...")}</p>}
                {alertsQ.isError && (
                  <ErrorState title={tx("Fire data is not available")} message="NASA FIRMS cannot be reached, so it is not known whether there are fires." onRetry={() => { alertsQ.refetch(); summaryQ.refetch(); }} />
                )}
                {total !== null && (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      {[[tx("Fires, last 24 h"), total], [tx("Areas with fires"), new Set(alerts.map((a) => a.zone_id)).size]].map(([label, value]) => (
                        <div key={label} className="rounded-xl bg-slate-800/60 px-3.5 py-3 ring-1 ring-slate-700/70">
                          <p className="text-[11px] text-slate-400">{label}</p>
                          <p className={`text-[24px] font-bold tabular-nums ${value ? "text-red-400" : "text-white"}`}>{value}</p>
                        </div>
                      ))}
                    </div>
                    {total === 0 && (
                      <p className="flex items-start gap-2.5 rounded-xl bg-emerald-500/10 p-3.5 text-[12px] leading-relaxed text-emerald-200 ring-1 ring-emerald-500/30">
                        <Shield className="mt-0.5 h-4 w-4 shrink-0" />No satellite saw a fire inside the monitored reserves in the last 24 hours. Small fires, or fires under cloud, can be missed.
                      </p>
                    )}
                  </>
                )}

                {!!alerts.length && (
                  <section>
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Fires seen by satellite")}</h3>
                    <ul className="space-y-2">
                      {alerts.map((a) => {
                        const c = CONFIDENCE[a.confidence] ?? CONFIDENCE.n;
                        return (
                          <li key={a.key}>
                            <button onClick={() => onAlertClick(a)}
                              className={`w-full rounded-xl p-3 text-left ring-1 transition-colors ${alert?.key === a.key ? "bg-slate-800 ring-red-500/60" : "bg-slate-800/50 ring-slate-700/60 hover:bg-slate-800"}`}>
                              <span className="flex items-center gap-2">
                                <Flame className="h-3.5 w-3.5 shrink-0 text-red-400" />
                                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-slate-100">{a.zone_name}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.cls}`}>{tx(c.label)}</span>
                              </span>
                              <span className="mt-1 block text-[11.5px] text-slate-300">{fmtIST(a.detected_at)} ({timeAgo(a.detected_at)})</span>
                              <span className="block text-[11px] tabular-nums text-slate-400">{a.lat.toFixed(3)}°N, {a.lon.toFixed(3)}°E · {power(a)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {!alertsQ.isError && !!summaryQ.data?.length && (
                  <section>
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Status of each area")}</h3>
                    <ul className="divide-y divide-slate-700/60 rounded-xl bg-slate-800/60 px-3.5 ring-1 ring-slate-700/70">
                      {summaryQ.data.map((z) => (
                        <li key={z.zone_id} className="flex items-center gap-2.5 py-2.5 text-[12px]">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS[z.status].dot}`} />
                          <span className="min-w-0 flex-1 truncate text-slate-200">{z.zone_name}</span>
                          <span className="text-slate-400">{z.alert_count ? `${z.alert_count} · ` : ""}{tx(STATUS[z.status].label)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <DarkCard title={tx("How it works")} icon={Info}>
                  <p className="text-[12px] leading-relaxed text-slate-300">
                    NASA FIRMS satellites look for hot spots several times a day. A hot spot inside a national park, tiger reserve or study area is listed here for 24 hours after the satellite saw it. 1–2 fires = watch, 3 or more = active.
                  </p>
                  {alertsQ.data?.updated && !alertsQ.isError && <p className="mt-2 text-[11px] text-slate-400">NASA data downloaded {fmtIST(alertsQ.data.updated)}.</p>}
                </DarkCard>
              </div>
            )}

            {tab === "layers" && (
              <div>
                <div className="mb-2 flex justify-end gap-3 text-[11.5px] font-semibold">
                  <button onClick={() => setLayers(ALL(true))} className="text-slate-300 hover:text-white">{tx("All on")}</button>
                  <button onClick={() => setLayers(ALL(false))} className="text-slate-300 hover:text-white">{tx("All off")}</button>
                </div>
                {LAYERS.map((l) => (
                  <label key={l.key} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-800/70">
                    <input type="checkbox" checked={layers[l.key]} onChange={() => setLayers((v) => ({ ...v, [l.key]: !v[l.key] }))} className="h-4 w-4 accent-emerald-500" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: l.color }} />
                    <span className="text-[12.5px] text-slate-200">{tx(l.label)}</span>
                  </label>
                ))}
                <p className="mt-3 border-t border-slate-800 pt-3 text-[11px] leading-relaxed text-slate-400">Names appear when you point at a place, and stay on when you zoom in. Outlines, roads, water and places: OpenStreetMap.</p>
              </div>
            )}
          </div>
        </aside>
      )}

      <main className="relative min-w-0 flex-1 overflow-hidden">
        {!sidebar && <h1 className="sr-only">{tx("Reserve Risk Analysis")}</h1>}
        <GISPortalMap
          activeRegion={regionId} visibleLayers={layers} alerts={alerts} scored={scored} flyTo={flyTo}
          onFeatureClick={onFeatureClick} onMapClick={onMapClick} onAlertClick={onAlertClick}
        />

        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start gap-2">
          <button onClick={() => setSidebar(!sidebar)} aria-expanded={sidebar} aria-label={sidebar ? "Close the side panel" : "Open the side panel"}
            className={`${FLOAT} pointer-events-auto flex h-11 w-10 shrink-0 items-center justify-center text-slate-300 hover:text-white`}>
            {sidebar ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          <div className={`${FLOAT} flex min-h-11 min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-1.5`}>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold leading-tight text-white">{region?.name}</p>
              <p className="truncate text-[11px] text-slate-400">{region?.state} · {tx(region?.boundary_type ?? "")}</p>
            </div>
            {band && analysis && (
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-white">
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40" style={{ background: band.color }} />
                {lang === "hi" ? band.labelHi : band.label} · <span className="tabular-nums">{analysis.risk.probability.toFixed(1)}%</span>
              </p>
            )}
          </div>
          <button onClick={() => setInfo(!info)} aria-expanded={info} aria-label={info ? "Hide the overview" : "Show the overview"}
            className={`${FLOAT} pointer-events-auto ml-auto flex h-11 w-10 shrink-0 items-center justify-center text-slate-300 hover:text-white`}>
            <Info className="h-4 w-4" />
          </button>
        </div>

        {info && region && (
          <div className={`${FLOAT} absolute right-3 top-[68px] z-10 max-h-[calc(100%-190px)] w-[250px] overflow-y-auto p-4`}>
            <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Overview")}</h2>
            <dl className="space-y-1.5 text-[12px]">
              {[
                [tx("Area"), `${region.area_sq_km} km²`], [tx("Elevation"), region.elevation], [tx("Peak fire months"), region.fire_season],
                [tx("Scored point"), `${region.scorePoint.lat.toFixed(2)}°N, ${region.scorePoint.lon.toFixed(2)}°E`],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="shrink-0 text-slate-400">{k}</dt><dd className="text-right font-medium text-slate-100">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{region.description}</p>
            <h2 className="mb-2 mt-3.5 border-t border-white/10 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">{tx("Map key")}</h2>
            <ul className="space-y-1.5">
              {MAP_KEY.map((k) => (
                <li key={k.label} className="flex items-center gap-2 text-[12px] text-slate-200">
                  <span className="h-3 w-6 shrink-0 rounded-sm border-2" style={{ borderColor: k.c.line, borderStyle: k.dashed ? "dashed" : "solid" }} />{tx(k.label)}
                </li>
              ))}
              <li className="flex items-center gap-2 text-[12px] text-slate-200"><span className="mx-1.5 h-3 w-3 shrink-0 rounded-full border-2 border-orange-400" />{tx("Scored point")}</li>
              <li className="flex items-center gap-2 text-[12px] text-slate-200"><span className="mx-1.5 h-3 w-3 shrink-0 rounded-full bg-red-600 ring-1 ring-white" />{tx("Fires inside reserves (24 h)")}</li>
              {PLACE_KEY.map((k) => (
                <li key={k.label} className="flex items-center gap-2 text-[12px] text-slate-200"><span className="mx-1.5 h-3 w-3 shrink-0 rounded-full ring-1 ring-white" style={{ background: k.color }} />{tx(k.label)}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-col-reverse items-start gap-2 pr-14">
          <p className={`${FLOAT} flex items-center gap-2 px-3 py-2 text-[12px] font-medium text-slate-100`} role="status">
            {alertsQ.isError
              ? <><AlertTriangle className="h-3.5 w-3.5 text-amber-400" />{tx("Fire data is not available")}</>
              : <><Flame className={`h-3.5 w-3.5 ${total ? "text-red-400" : "text-slate-400"}`} />{tx("Fires inside reserves (24 h)")}: {total ?? "…"}</>}
          </p>
          {feature && (
            <div className={`${FLOAT} pointer-events-auto flex w-full max-w-[380px] items-start gap-3 p-3.5`} role="dialog" aria-label={feature.name}>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-emerald-300">{tx(feature.tag)}</p>
                <p className="text-[14px] font-bold text-white">{feature.name}</p>
                {feature.detail && <p className="text-[12px] text-slate-300">{feature.detail}</p>}
              </div>
              <button onClick={closeFeature} aria-label={tx("Close")} className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
          )}
        </div>

        <PredictionModal />
      </main>
    </div>
  );
}
