"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import { useLang } from "@/components/auth/LanguageProvider";
import EnglishNote from "@/components/ui/english-note";
import { m as motion } from "framer-motion";
import {
  Satellite, Activity, Calendar, TrendingDown, TrendingUp, Minus,
  AlertTriangle, CheckCircle2, Database, Clock, Shield,
  MapPin, Play, ExternalLink, Download, Info, ImageOff,
} from "lucide-react";

// ── Types (match backend/routers/monitoring.py and services/satellite_provider.py) ──
interface ZoneItem { id: number; name: string; type: string; area_ha: number | null; metadata?: { real_source?: string } }
interface Scene { id: string; datetime: string | null; cloud_pct: number | null }
interface PeriodEvidence {
  start: string; end: string;
  median_ndvi: number; p10_ndvi: number; p90_ndvi: number; mean_ndvi: number;
  vegetated_pct: number; pixels_clear: number; pixel_size_m: number;
  measured_area_pct: number | null;
  scene_count: number | null; image_dates: number | null; scenes: Scene[]; browser_url: string;
}
interface Evidence {
  satellite: string; service: string; ndvi_formula: string; method: string;
  cloud_filter_pct: number; vegetated_threshold: number; zone_area_ha: number | null;
  same_season: boolean; before: PeriodEvidence; after: PeriodEvidence;
}
interface ScanResult {
  zone_id: number; zone_name: string;
  before_ndvi: number; after_ndvi: number; ndvi_change: number;
  affected_area_ha: number; severity: string; change_type: string;
  detected_at: string; data_source: string; summary: string; evidence: Evidence;
}
interface ProviderInfo { name: string; available: boolean }
interface Limits { earliest_date: string; max_period_days: number; cloud_filter_pct: number; default_season: [string, string] }
interface ScanHistory {
  id: number; zone_name: string; before_year: number; after_year: number; severity: string;
  ndvi_change: number; before_ndvi: number | null; after_ndvi: number | null;
  created_at: string; data_source: string;
}
type Period = { start: string; end: string };

const SEV_COLORS: Record<string, string> = {
  critical: "#DC2626", significant: "#F97316", moderate: "#F59E0B", minor: "#64748B", none: "#16A34A",
};
const SEV_TEXT: Record<string, string> = {
  critical: "Very large drop or rise in greenness (0.20 or more)",
  significant: "Large change in greenness (0.10 to 0.20)",
  moderate: "Clear change in greenness (0.05 to 0.10)",
  minor: "Small change in greenness (0.02 to 0.05)",
  none: "Almost no change in greenness (less than 0.02)",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Same colour scale as the NDVI pictures drawn by the backend.
const NDVI_RAMP = ["#a50026", "#d73027", "#fdae61", "#fee08b", "#d9ef8b", "#91cf60", "#1a9850", "#006837"];
const NDVI_STOPS = ["-0.2", "0", "0.2", "0.4", "0.5", "0.6", "0.7", "0.85"];

const DAY_MS = 86_400_000;
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS) + 1;
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const fmtDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtNum = (v: number, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : "—");

/** Months fromM..toM of a year (wrapping into the next year if toM < fromM), cut at today. */
function seasonPeriod(year: number, fromM: number, toM: number): Period & { clipped: boolean } {
  const endYear = toM < fromM ? year + 1 : year;
  const start = `${year}-${pad(fromM)}-01`;
  let end = `${endYear}-${pad(toM)}-${pad(lastDay(endYear, toM))}`;
  const today = todayIso();
  const clipped = end > today;
  if (clipped) end = today;
  return { start, end, clipped };
}

function checkPeriod(p: Period, label: string, limits: Limits | null): string | null {
  if (!p.start || !p.end) return `${label}: enter both dates.`;
  if (p.start > todayIso()) return `${label}: this period has not started yet.`;
  if (p.start > p.end) return `${label}: the start date is after the end date.`;
  const earliest = limits?.earliest_date ?? "2015-06-23";
  if (p.start < earliest) return `${label}: Sentinel-2 images start on ${fmtDate(earliest)}.`;
  if (p.end > todayIso()) return `${label}: the end date is in the future.`;
  const maxDays = limits?.max_period_days ?? 366;
  if (daysBetween(p.start, p.end) > maxDays) return `${label}: a period can be at most ${maxDays} days long.`;
  return null;
}

const noStore = () => () => {};

/** Drawn only in the browser: the page depends on today's date, and the ready-made page keeps the date it was built on. */
export default function MonitoringPage() {
  const inBrowser = useSyncExternalStore(noStore, () => true, () => false);
  return inBrowser ? <Monitoring /> : <div className="min-h-[calc(100vh-64px)] bg-[#F8FAFC]" />;
}

/** The last year whose October-December season is over. */
const LAST_FULL_YEAR = String(new Date().getUTCFullYear() - 1);

function Monitoring() {
  const { tx } = useLang();
  const [zones, setZones] = useState<ZoneItem[]>([]);
  const [zoneId, setZoneId] = useState<number | null>(null);
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [history, setHistory] = useState<ScanHistory[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mode, setMode] = useState<"season" | "custom">("season");
  const [beforeYear, setBeforeYear] = useState("2019");
  const [afterYear, setAfterYear] = useState(LAST_FULL_YEAR);
  const [fromMonth, setFromMonth] = useState(10);
  const [toMonth, setToMonth] = useState(12);
  const [custom, setCustom] = useState<{ before: Period; after: Period }>({
    before: { start: "2019-10-01", end: "2019-12-31" },
    after: { start: `${LAST_FULL_YEAR}-10-01`, end: `${LAST_FULL_YEAR}-12-31` },
  });

  const [scanning, setScanning] = useState(false);
  const [scanZone, setScanZone] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [tab, setTab] = useState<"scan" | "history">("scan");

  const loadHistory = useCallback(() => {
    fetchJson<ScanHistory[]>(api("/api/v1/monitoring/history?limit=20")).then((h) => { setHistory(h); setHistoryFailed(false); }).catch(() => setHistoryFailed(true));
  }, []);

  const loadAll = useCallback(() => {
    let failed = false;
    const onErr = (e: Error) => { failed = true; setLoadError(e.message); };
    Promise.all([
      fetchJson<ZoneItem[]>(api("/api/v1/gis/map-data")).then((all) => {
        const reserves = all.filter((x) => x.type === "reserve");
        setZones(reserves);
        if (reserves.length > 0) setZoneId((cur) => cur ?? reserves[0].id);
      }).catch(onErr),
      fetchJson<ProviderInfo>(api("/api/v1/monitoring/provider")).then(setProvider).catch(onErr),
      fetchJson<Limits>(api("/api/v1/monitoring/limits")).then(setLimits).catch(onErr),
    ]).then(() => { if (!failed) setLoadError(null); });
    loadHistory();
  }, [loadHistory]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // After a failed load (server restarting, database briefly down) try again every 30 s until it works.
  useEffect(() => {
    if (!loadError) return;
    const id = setInterval(loadAll, 30_000);
    return () => clearInterval(id);
  }, [loadError, loadAll]);

  const minYear = Number((limits?.earliest_date ?? "2015").slice(0, 4));
  const maxYear = new Date().getFullYear();

  // The two periods that will be compared, worked out from the inputs.
  // Cheap to work out, so it is simply recomputed on each render (the React compiler memoizes it).
  const plan = (() => {
    if (mode === "custom") {
      const err = checkPeriod(custom.before, "Baseline", limits) ?? checkPeriod(custom.after, "Comparison", limits)
        ?? (custom.before.start === custom.after.start && custom.before.end === custom.after.end ? "The two periods are the same." : null);
      return { before: custom.before, after: custom.after, error: err, note: null as string | null };
    }
    const by = Number(beforeYear), ay = Number(afterYear);
    for (const [y, label] of [[by, "Baseline year"], [ay, "Comparison year"]] as const) {
      if (!Number.isInteger(y) || y < minYear || y > maxYear) {
        return { before: null, after: null, error: `${label}: type a year from ${minYear} to ${maxYear}.`, note: null };
      }
    }
    if (by === ay) return { before: null, after: null, error: "Pick two different years.", note: null };
    const b = seasonPeriod(by, fromMonth, toMonth), a = seasonPeriod(ay, fromMonth, toMonth);
    const err = checkPeriod(b, "Baseline", limits) ?? checkPeriod(a, "Comparison", limits);
    const clipped = [b, a].find((p) => p.clipped);
    const note = clipped ? `This season is not over yet, so it stops at today (${fmtDate(clipped.end)}). The two periods are not the same length.` : null;
    return { before: { start: b.start, end: b.end }, after: { start: a.start, end: a.end }, error: err, note };
  })();

  const zone = zones.find((z) => z.id === zoneId) ?? null;

  const runScan = useCallback(async () => {
    if (!zoneId || !plan.before || !plan.after || plan.error) return;
    setScanning(true); setScanError(null); setResult(null); setTab("scan");
    setScanZone(zones.find((z) => z.id === zoneId)?.name ?? "the zone");
    // On a phone or tablet the results are far below the button, so go there.
    const panel = panelRef.current;
    if (panel && panel.getBoundingClientRect().top > window.innerHeight * 0.6) panel.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      const r = await fetchJson<ScanResult>(api("/api/v1/monitoring/scan"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          zone_id: zoneId,
          before_start: plan.before.start, before_end: plan.before.end,
          after_start: plan.after.start, after_end: plan.after.end,
        }),
        timeoutMs: 300_000, // a first-time scan of a long period can take a minute or two
      });
      setResult(r);
      loadHistory();
    } catch (e) {
      setScanError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }, [zoneId, zones, plan, loadHistory]);

  const downloadEvidence = useCallback(() => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ndvi_${result.zone_name.replace(/\W+/g, "_")}_${result.evidence.before.start}_vs_${result.evidence.after.start}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [result]);

  const sev = result?.severity || "none";
  const ev = result?.evidence;

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F8FAFC]">
      {loadError && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-6 py-2 text-[13px] text-red-700">
          Could not load some data: {tx(loadError)}. Trying again every 30 seconds.
        </div>
      )}
      {/* Header */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2"><Satellite className="h-5 w-5 text-blue-600" /><h1 className="text-[20px] font-bold text-slate-900 tracking-tight">{tx("NDVI Change")}</h1></div>
            <p className="text-[12px] text-slate-500 mt-0.5">Compare how green a forest was in any two periods · measured from Sentinel-2 satellite images</p>
            <EnglishNote />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {provider && (
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${provider.available ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                {provider.available ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                {provider.available ? `${provider.name} connected` : `${provider.name} not connected: only saved measurements can be shown`}
              </span>
            )}
            <button onClick={runScan} disabled={scanning || !zoneId || !!plan.error} className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-[13px] font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition-all shadow-md shadow-blue-200">
              <Play className="h-4 w-4" />{tx(scanning ? "Measuring..." : "Run Detection")}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 md:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Sidebar */}
          <div className="space-y-4">
            {/* Zone selector */}
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/60">
              <div className="flex items-center gap-2 mb-3"><MapPin className="h-4 w-4 text-blue-600" /><span className="text-[12px] font-bold uppercase tracking-wider text-slate-400">{tx("Target Zone")}</span></div>
              <select aria-label="Target zone" value={zoneId || ""} onChange={(e) => setZoneId(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] font-semibold text-slate-700">
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
              {zone && (
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  {zone.area_ha != null && <>Area: <b>{(zone.area_ha / 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })} km²</b>. </>}
                  {zone.metadata?.real_source && <>Boundary: {zone.metadata.real_source}.</>}
                </p>
              )}
            </div>

            {/* Time range */}
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/60">
              <div className="flex items-center gap-2 mb-3"><Calendar className="h-4 w-4 text-blue-600" /><span className="text-[12px] font-bold uppercase tracking-wider text-slate-400">{tx("Time Range")}</span></div>
              <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
                {([["season", "Same months, two years"], ["custom", "Any dates"]] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors ${mode === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{tx(label)}</button>
                ))}
              </div>

              {mode === "season" ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-bold uppercase text-slate-400">{tx("Baseline year")}
                      <input type="number" inputMode="numeric" min={minYear} max={maxYear} value={beforeYear} onChange={(e) => setBeforeYear(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[13px] font-normal normal-case text-slate-700" />
                    </label>
                    <label className="text-[10px] font-bold uppercase text-slate-400">{tx("Compare year")}
                      <input type="number" inputMode="numeric" min={minYear} max={maxYear} value={afterYear} onChange={(e) => setAfterYear(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[13px] font-normal normal-case text-slate-700" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-bold uppercase text-slate-400">{tx("From month")}
                      <select value={fromMonth} onChange={(e) => setFromMonth(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[13px] font-normal normal-case text-slate-700">
                        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                      </select>
                    </label>
                    <label className="text-[10px] font-bold uppercase text-slate-400">{tx("To month")}
                      <select value={toMonth} onChange={(e) => setToMonth(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[13px] font-normal normal-case text-slate-700">
                        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-500">Type any year from {minYear} to {maxYear}. The same months are used in both years, so normal seasonal leaf change is not mistaken for forest loss. Oct–Dec is a good choice: few clouds, leaves still on.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(["before", "after"] as const).map((k) => (
                    <div key={k}>
                      <p className="text-[10px] font-bold uppercase text-slate-400 mb-1">{tx(k === "before" ? "Baseline period" : "Comparison period")}</p>
                      <div className="grid grid-cols-2 gap-2">
                        {(["start", "end"] as const).map((f) => (
                          <input key={f} type="date" aria-label={`${k === "before" ? "Baseline" : "Comparison"} ${f === "start" ? "from" : "to"}`}
                            min={limits?.earliest_date} max={todayIso()} value={custom[k][f]}
                            onChange={(e) => setCustom((c) => ({ ...c, [k]: { ...c[k], [f]: e.target.value } }))}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[12px] text-slate-700" />
                        ))}
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] leading-relaxed text-slate-500">Type or pick any dates from {fmtDate(limits?.earliest_date ?? "2015-06-23")} to today. Each period can be up to {limits?.max_period_days ?? 366} days. Periods of at least a month work best, because clouds hide many single days.</p>
                </div>
              )}

              {plan.before && plan.after && !plan.error && (
                <div className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-[11px] leading-relaxed text-blue-800">
                  Will compare <b>{fmtDate(plan.before.start)} – {fmtDate(plan.before.end)}</b> with <b>{fmtDate(plan.after.start)} – {fmtDate(plan.after.end)}</b>.
                </div>
              )}
              {plan.note && !plan.error && <p className="mt-2 text-[11px] text-amber-700">{plan.note}</p>}
              {plan.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700">{plan.error}</p>}
            </div>

            {/* Data source */}
            <div className="rounded-2xl bg-gradient-to-br from-slate-50 to-blue-50 p-4 ring-1 ring-slate-200/60">
              <div className="flex items-center gap-2 mb-2"><Database className="h-4 w-4 text-blue-600" /><span className="text-[12px] font-bold text-slate-700">{tx("Where the data comes from")}</span></div>
              <ul className="space-y-1.5 text-[12px] leading-relaxed text-slate-600">
                <li><b>Satellite:</b> Sentinel-2 (European Space Agency), Level-2A images, 10 m detail.</li>
                <li><b>Service:</b> Copernicus Data Space Ecosystem. Every number is measured live from these images when you press Run Detection. Nothing is estimated or made up.</li>
                <li><b>Images used:</b> those with at most {limits?.cloud_filter_pct ?? 30}% cloud. Cloudy pixels inside them are skipped.</li>
              </ul>
              <div className="mt-2 flex flex-col gap-1 text-[11px]">
                <a className="inline-flex items-center gap-1 text-blue-700 hover:underline" href="https://documentation.dataspace.copernicus.eu/Data/SentinelMissions/Sentinel2.html" target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3 w-3" />About Sentinel-2 data</a>
                <a className="inline-flex items-center gap-1 text-blue-700 hover:underline" href="https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Statistical.html" target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3 w-3" />How the statistics are calculated (API)</a>
                <a className="inline-flex items-center gap-1 text-blue-700 hover:underline" href="https://browser.dataspace.copernicus.eu/" target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3 w-3" />Copernicus Browser (check images yourself)</a>
              </div>
            </div>
          </div>

          {/* Main content */}
          <div ref={panelRef} className="lg:col-span-2 space-y-6 min-w-0 scroll-mt-20">
            {/* Tabs */}
            <div className="flex gap-1 border-b border-slate-200">
              {[{ key: "scan" as const, label: "Change Detection", icon: Activity }, { key: "history" as const, label: "Scan History", icon: Clock }].map((t) => (
                <button key={t.key} onClick={() => setTab(t.key)} className={`flex items-center gap-2 px-5 py-3 text-[13px] font-medium border-b-2 transition-colors ${tab === t.key ? "border-blue-600 text-blue-600" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
                  <t.icon className="h-3.5 w-3.5" />{tx(t.label)}
                </button>
              ))}
              {history.length > 0 && <span className="ml-auto self-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-600">last {history.length} scans</span>}
            </div>

            {/* Loading */}
            {scanning && tab === "scan" && (
              <div className="flex flex-col items-center justify-center py-16 rounded-2xl bg-white ring-1 ring-slate-200/60">
                <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-blue-600 border-t-transparent mb-4" />
                <p className="text-[14px] font-semibold text-slate-700">{tx("Measuring satellite images...")}</p>
                <p className="text-[12px] text-slate-400 mt-1 text-center px-4">Reading every clear Sentinel-2 image of {scanZone} in both periods. A new period takes about 10–60 seconds; one measured before shows at once.</p>
              </div>
            )}

            {/* Error */}
            {!scanning && scanError && tab === "scan" && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
                <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <p className="text-[13px] font-semibold text-red-800">{tx("The comparison could not be made")}</p>
                  <p className="text-[12px] text-red-700 mt-0.5">{tx(scanError)}</p>
                </div>
              </div>
            )}

            {/* Empty state */}
            {!scanning && !scanError && !result && tab === "scan" && (
              <div className="rounded-2xl bg-white p-8 ring-1 ring-slate-200/60 text-center">
                <Satellite className="mx-auto h-9 w-9 text-blue-500" />
                <p className="mt-3 text-[15px] font-semibold text-slate-800">{tx("Choose a zone and two periods, then press Run Detection")}</p>
                <p className="mx-auto mt-1 max-w-md text-[12px] leading-relaxed text-slate-500">You will see a satellite greenness picture of each period side by side, the measured numbers, and the exact list of satellite images they came from, with links to check them on the official Copernicus Browser.</p>
              </div>
            )}

            {/* Results */}
            {!scanning && result && ev && tab === "scan" && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                {/* Severity banner */}
                <div className="rounded-2xl border-2 bg-white p-5" style={{ borderColor: SEV_COLORS[sev] }}>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="rounded-full px-3 py-1 text-[12px] font-bold text-white" style={{ background: SEV_COLORS[sev] }}>{tx(sev === "none" ? "NO CLEAR CHANGE" : result.severity.toUpperCase())}</span>
                    <span className="text-[13px] font-semibold" style={{ color: SEV_COLORS[sev] }}>
                      {result.change_type === "declining" ? <TrendingDown className="h-4 w-4 inline" /> : result.change_type === "improving" ? <TrendingUp className="h-4 w-4 inline" /> : <Minus className="h-4 w-4 inline" />} {tx(result.change_type === "declining" ? "less green" : result.change_type === "improving" ? "greener" : "about the same")}
                    </span>
                  </div>
                  <h2 className="text-[17px] font-bold text-slate-900">{result.zone_name}</h2>
                  <p className="text-[13px] text-slate-600 mt-1">
                    The middle greenness value (median NDVI) went from <b>{fmtNum(result.before_ndvi)}</b> to <b>{fmtNum(result.after_ndvi)}</b>, a change of <b>{result.ndvi_change > 0 ? "+" : ""}{fmtNum(result.ndvi_change)}</b>. {SEV_TEXT[sev]}.
                  </p>
                </div>

                {!ev.same_season && (
                  <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-[12px] text-amber-800 ring-1 ring-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>The two periods cover different months. Forests are naturally greener in some months (for example after the monsoon) than others, so part of this change may be the normal season and not forest loss. For a fair test, compare the same months.</span>
                  </div>
                )}

                {(() => {
                  const thin = ([["baseline", ev.before], ["comparison", ev.after]] as const).filter(([, p]) => p.image_dates != null && p.image_dates < 6);
                  if (!thin.length) return null;
                  return (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-[12px] text-amber-800 ring-1 ring-amber-200">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>Few satellite images: the {thin.map(([n, p]) => `${n} period has images from only ${p.image_dates} day${p.image_dates === 1 ? "" : "s"}`).join(" and the ")}. With so few images, clouds, haze or one unusual day can move the numbers, so treat this result with care. A longer period or a later year (two satellites since 2017) gives more images.</span>
                    </div>
                  );
                })()}

                {/* Change numbers */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    { label: "Greenness change", value: `${result.ndvi_change > 0 ? "+" : ""}${fmtNum(result.ndvi_change)}`, cls: result.ndvi_change < -0.02 ? "text-red-600" : result.ndvi_change > 0.02 ? "text-emerald-600" : "text-slate-700", hint: "Median NDVI, comparison minus baseline" },
                    { label: "Relative change", value: result.before_ndvi ? `${result.ndvi_change > 0 ? "+" : ""}${((result.ndvi_change / Math.abs(result.before_ndvi)) * 100).toFixed(1)}%` : "—", cls: "text-slate-700", hint: "Change ÷ baseline median" },
                    { label: "Green share change", value: `${ev.after.vegetated_pct - ev.before.vegetated_pct > 0 ? "+" : ""}${(ev.after.vegetated_pct - ev.before.vegetated_pct).toFixed(1)} pts`, cls: "text-slate-700", hint: `Share of pixels with NDVI above ${ev.vegetated_threshold}` },
                    { label: "Green area lost", value: result.affected_area_ha > 0 ? `${result.affected_area_ha.toLocaleString("en-IN", { maximumFractionDigits: 0 })} ha` : "None", cls: result.affected_area_ha > 0 ? "text-orange-600" : "text-emerald-600", hint: "Drop in green share × zone area" },
                  ].map((k) => (
                    <div key={k.label} className="rounded-2xl bg-white p-4 text-center ring-1 ring-slate-200/60" title={k.hint}>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{tx(k.label)}</p>
                      <p className={`text-[20px] font-black tabular-nums ${k.cls}`}>{tx(k.value)}</p>
                      <p className="mt-1 text-[10px] text-slate-400 leading-tight">{k.hint}</p>
                    </div>
                  ))}
                </div>

                {/* Side by side periods */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {([["Baseline", ev.before], ["Comparison", ev.after]] as const).map(([label, p]) => (
                    <PeriodCard key={`${label}-${result.zone_id}-${p.start}-${p.end}`} label={label} p={p} zoneId={result.zone_id} cloudPct={ev.cloud_filter_pct} />
                  ))}
                </div>

                {/* Legend */}
                <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200/60">
                  <p className="text-[11px] font-semibold text-slate-600 mb-1.5">Picture colours (NDVI greenness)</p>
                  <div className="flex h-2.5 overflow-hidden rounded-full">{NDVI_RAMP.map((c) => <div key={c} className="flex-1" style={{ background: c }} />)}</div>
                  <div className="mt-1 flex justify-between text-[10px] tabular-nums text-slate-500">{NDVI_STOPS.map((s) => <span key={s}>{s}</span>)}</div>
                  <p className="mt-1 text-[10px] text-slate-500">Red = water, bare ground or buildings. Yellow = thin plants or crops. Dark green = thick forest. Transparent = no clear image in that period.</p>
                </div>

                {/* How to read */}
                <details className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200/60 text-[12px] text-slate-600">
                  <summary className="cursor-pointer font-semibold text-slate-700 inline-flex items-center gap-1.5"><Info className="h-3.5 w-3.5 text-blue-600" />{tx("How to read these numbers")}</summary>
                  <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
                    <li><b>NDVI</b> is a greenness score from −1 to 1, worked out from red and near-infrared light: {ev.ndvi_formula}. Thick healthy forest is usually above 0.6; bare ground near 0.1; water below 0.</li>
                    <li><b>How it is measured:</b> {ev.method}</li>
                    <li><b>Median</b> = the middle value; half of the zone is greener, half is less green. <b>Range</b> shows the 10th to 90th percentile, so very low and very high spots are left out.</li>
                    <li><b>{tx("Green share")}</b> = the part of the zone with NDVI above {ev.vegetated_threshold}. <b>Green area lost</b> = drop in green share × zone area{ev.zone_area_ha ? ` (${ev.zone_area_ha.toLocaleString("en-IN")} ha)` : ""}.</li>
                    <li><b>Change level:</b> less than 0.02 = no clear change, 0.02–0.05 minor, 0.05–0.10 moderate, 0.10–0.20 significant, 0.20 or more critical.</li>
                    <li><b>Limits:</b> a drop in greenness can come from fire, cutting, drought, crop harvest or a dry year. This page shows that greenness changed; it does not say why. Check the pictures and visit the place before acting.</li>
                  </ul>
                </details>

                {/* Evidence footer */}
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/60">
                  <Database className="h-4 w-4 text-slate-400" />
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-[11px] font-medium text-slate-600">Source: {ev.satellite}. {ev.service}.</p>
                    <p className="text-[10px] text-slate-400">Saved as: {result.data_source} · measured {new Date(result.detected_at).toLocaleString()}</p>
                  </div>
                  <button onClick={downloadEvidence} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50">
                    <Download className="h-3.5 w-3.5" />{tx("Download evidence (JSON)")}
                  </button>
                </div>
              </motion.div>
            )}

            {/* History tab */}
            {tab === "history" && (
              <div className="space-y-3">
                {historyFailed && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 p-4 text-[13px] text-red-800 ring-1 ring-red-200">
                    {tx("The scan history could not be loaded.")}
                    <button onClick={loadHistory} className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold ring-1 ring-red-200 hover:bg-red-100">{tx("Try again")}</button>
                  </div>
                )}
                {!historyFailed && history.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-16 rounded-2xl bg-white ring-1 ring-slate-200/60 text-slate-400">
                    <Shield className="h-8 w-8 mb-3" />
                    <p className="text-[14px] font-medium">{tx("No scans yet")}</p>
                    <p className="text-[12px] mt-1">Run a change detection scan to see history</p>
                  </div>
                )}
                {history.map((h) => (
                  <div key={h.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/60">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white" style={{ background: SEV_COLORS[h.severity] || "#94A3B8" }}>{tx(h.severity === "none" ? "NO CLEAR CHANGE" : h.severity.toUpperCase())}</span>
                        <span className="text-[13px] font-bold text-slate-700">{h.zone_name}</span>
                      </div>
                      <span className="text-[11px] text-slate-400">measured {new Date(h.created_at).toLocaleString()}</span>
                    </div>
                    <p className="text-[12px] text-slate-600">
                      {historyPeriods(h)} · median NDVI {h.before_ndvi != null ? fmtNum(h.before_ndvi) : "?"} → {h.after_ndvi != null ? fmtNum(h.after_ndvi) : "?"} ({h.ndvi_change > 0 ? "+" : ""}{fmtNum(h.ndvi_change)})
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">Source: {h.data_source}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Readable periods of a stored scan (exact dates are in data_source; older scans used Oct–Dec). */
function historyPeriods(h: ScanHistory): string {
  const m = h.data_source.match(/(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2}) vs (\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/);
  if (m) return `${fmtDate(m[1])} – ${fmtDate(m[2])} vs ${fmtDate(m[3])} – ${fmtDate(m[4])}`;
  const months = h.data_source.match(/months (\d+)-(\d+)/);
  const span = months ? `${MONTHS[Number(months[1]) - 1]}–${MONTHS[Number(months[2]) - 1]}` : "";
  return `${span} ${h.before_year} vs ${span} ${h.after_year}`.trim();
}

function PeriodCard({ label, p, zoneId, cloudPct }: { label: string; p: PeriodEvidence; zoneId: number; cloudPct: number }) {
  const { tx } = useLang();
  const [imgState, setImgState] = useState<"loading" | "ok" | "error">("loading");
  const src = api(`/api/v1/monitoring/ndvi-image?zone_id=${zoneId}&start=${p.start}&end=${p.end}`);
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/60 min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{tx(label)}</p>
      <p className="text-[13px] font-semibold text-slate-800">{fmtDate(p.start)} – {fmtDate(p.end)}</p>

      <div className="relative mt-2 flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] ring-1 ring-slate-200">
        {imgState === "loading" && <div className="absolute inset-0 flex flex-col items-center justify-center text-[11px] text-slate-400"><div className="mb-2 h-6 w-6 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />{tx("Loading satellite picture...")}</div>}
        {imgState === "error" && <div className="flex flex-col items-center text-[11px] text-slate-400"><ImageOff className="mb-1 h-6 w-6" />{tx("Picture not available")}</div>}
        {/* eslint-disable-next-line @next/next/no-img-element -- PNG made on the fly by our API, not a static asset */}
        <img src={src} alt={`Measured NDVI of the zone, ${p.start} to ${p.end}`} loading="lazy" decoding="async"
          onLoad={() => setImgState("ok")} onError={() => setImgState("error")}
          className={`max-h-full max-w-full object-contain transition-opacity ${imgState === "ok" ? "opacity-100" : "opacity-0"}`} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
        <dt className="text-slate-500">{tx("Median NDVI")}</dt><dd className="text-right font-bold tabular-nums text-slate-800">{fmtNum(p.median_ndvi)}</dd>
        <dt className="text-slate-500">Range (10th–90th)</dt><dd className="text-right tabular-nums text-slate-700">{fmtNum(p.p10_ndvi, 2)} – {fmtNum(p.p90_ndvi, 2)}</dd>
        <dt className="text-slate-500">{tx("Average NDVI")}</dt><dd className="text-right tabular-nums text-slate-700">{fmtNum(p.mean_ndvi)}</dd>
        <dt className="text-slate-500">{tx("Green share")}</dt><dd className="text-right tabular-nums text-slate-700">{p.vegetated_pct.toFixed(1)}%</dd>
        <dt className="text-slate-500">{tx("Images used")}</dt><dd className="text-right tabular-nums text-slate-700">{p.scene_count ?? "?"}{p.image_dates != null ? ` (${p.image_dates} days)` : ""}</dd>
        <dt className="text-slate-500">{tx("Zone covered")}</dt><dd className="text-right tabular-nums text-slate-700">{p.measured_area_pct != null ? `${p.measured_area_pct.toFixed(0)}%` : "?"}</dd>
        <dt className="text-slate-500">{tx("Pixels measured")}</dt><dd className="text-right tabular-nums text-slate-700">{p.pixels_clear.toLocaleString("en-IN")} (~{p.pixel_size_m} m)</dd>
      </dl>

      <a href={p.browser_url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline">
        <ExternalLink className="h-3 w-3" />Open these dates in Copernicus Browser
      </a>

      {p.scenes.length > 0 && (
        <details className="mt-2 text-[11px]">
          <summary className="cursor-pointer text-slate-600">List of the {p.scenes.length} satellite images (cloud ≤ {cloudPct}%)</summary>
          <div className="mt-1 max-h-48 overflow-auto rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
            <table className="w-full text-left text-[10px]">
              <thead className="text-slate-400"><tr><th className="pr-2 font-semibold">Date</th><th className="pr-2 font-semibold">Cloud</th><th className="font-semibold">Image ID</th></tr></thead>
              <tbody className="text-slate-600">
                {p.scenes.map((s) => (
                  <tr key={s.id}>
                    <td className="pr-2 whitespace-nowrap tabular-nums">{s.datetime?.slice(0, 10)}</td>
                    <td className="pr-2 tabular-nums">{s.cloud_pct != null ? `${s.cloud_pct.toFixed(0)}%` : "?"}</td>
                    <td className="break-all font-mono">{s.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
