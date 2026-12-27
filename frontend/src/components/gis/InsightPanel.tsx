"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Flame, MinusCircle, RefreshCw, XCircle } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import {
  MONTHS, ageMinutes, fmtIST, timeAgo,
  type Detection, type FenceRegion, type FiresResponse, type HistoryIndex,
} from "@/lib/geofence";

type Tab = "live" | "history" | "details";

interface Props {
  region: FenceRegion;
  fires: FiresResponse | undefined;
  firesLoading: boolean;
  firesFetching: boolean;
  firesError: string | null;
  days: number;
  onDays: (d: number) => void;
  onRefresh: () => void;
  selectedId: string | null;
  onPickFire: (d: Detection) => void;
  history: HistoryIndex | undefined;
  /** Set when the past-fires overview could not be loaded; calling it tries again. */
  onHistoryRetry?: () => void;
  year: number | null;
  onYear: (y: number | null) => void;
}

const DAY_OPTIONS = [1, 2, 3, 5];

// History charts: tallest bar in px. Labels need the rest of the chart's height, so bars never get squeezed.
const YEAR_BAR_PX = 84;
const MONTH_BAR_PX = 50;
const MIN_SEASON_FIRES = 20; // fewer fires than this say nothing about a season

function Kpi({ label, value, tone = "slate" }: { label: string; value: string; tone?: "red" | "amber" | "slate" }) {
  const { tx } = useLang();
  const c = tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : "text-slate-900";
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
      <p className="text-[10.5px] font-medium text-slate-500">{tx(label)}</p>
      <p className={`text-[17px] font-bold tabular-nums leading-tight ${c}`}>{value}</p>
    </div>
  );
}

function LiveTab(p: Props) {
  const { tx } = useLang();
  const list = useMemo(() => p.fires?.detections.filter((d) => d.region_id === p.region.id) ?? [], [p.fires, p.region.id]);
  const s = p.fires?.regions.find((r) => r.region_id === p.region.id);
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="Time window">
          {DAY_OPTIONS.map((d) => (
            <button
              key={d}
              role="radio"
              aria-checked={p.days === d}
              onClick={() => p.onDays(d)}
              className={`flex-1 rounded-md py-1 text-[11.5px] font-semibold ${p.days === d ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
            >
              {tx(d === 1 ? "24 h" : `${d} days`)}
            </button>
          ))}
        </div>
        <button
          onClick={p.onRefresh}
          aria-label="Refresh live fires"
          className="rounded-lg p-1.5 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${p.firesFetching ? "animate-spin" : ""}`} />
        </button>
      </div>

      {p.firesError && !p.fires ? (
        <div className="flex gap-2 rounded-lg bg-red-50 p-3 text-[12px] text-red-700 ring-1 ring-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">{tx("Live fire data is not available")}</p>
            <p className="mt-0.5 text-red-600">{tx(p.firesError)}. No fire points are shown instead of guessing.</p>
          </div>
        </div>
      ) : p.firesLoading && !p.fires ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
          <p className="text-[11px] text-slate-400">{tx("Asking NASA FIRMS for the latest satellite passes…")}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Kpi label="Inside the fence" value={String(s?.inside ?? 0)} tone={s?.inside ? "red" : "slate"} />
            <Kpi label={`Within ${p.fires?.ring_km ?? 5} km outside`} value={String(s?.ring ?? 0)} tone={s?.ring ? "amber" : "slate"} />
            <Kpi label="High confidence" value={String(s?.high_confidence ?? 0)} />
            <Kpi label="Strongest fire" value={s?.max_frp_mw != null ? `${s.max_frp_mw.toFixed(1)} MW` : "—"} />
          </div>

          {list.length === 0 ? (
            <div className="flex gap-2 rounded-lg bg-emerald-50 p-3 text-[12px] text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                No fires seen inside {p.region.name} or within {p.fires?.ring_km ?? 5} km of it in the last{" "}
                {p.days === 1 ? "24 hours" : `${p.days} days`}. In mainland India, satellites saw {p.fires?.india_total.toLocaleString("en-IN") ?? 0} fire points in this window.
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {list.map((d) => (
                <li key={d.id}>
                  <button
                    onClick={() => p.onPickFire(d)}
                    className={`flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left ring-1 transition-colors ${
                      p.selectedId === d.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${d.status === "inside" ? "bg-red-600" : "bg-amber-500"}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[12.5px] font-semibold">
                          {d.status === "inside" ? "Inside fence" : `${d.distance_km} km outside`}
                        </p>
                        <p className={`shrink-0 text-[10.5px] ${p.selectedId === d.id ? "text-slate-300" : "text-slate-400"}`}>{timeAgo(d.time_utc)}</p>
                      </div>
                      <p className={`text-[11px] ${p.selectedId === d.id ? "text-slate-300" : "text-slate-500"}`}>
                        {fmtIST(d.time_utc)} · {d.confidence} confidence{d.frp_mw != null ? ` · ${d.frp_mw.toFixed(1)} MW` : ""}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {p.fires && (
            <div className="rounded-lg bg-slate-50 p-3 text-[11px] text-slate-500 ring-1 ring-slate-200/70">
              <p className="mb-1.5 font-semibold text-slate-600">Satellite feeds · checked {timeAgo(p.fires.fetched_at)}</p>
              {ageMinutes(p.fires.fetched_at) > 60 && (
                <p className="mb-1.5 rounded bg-amber-50 px-2 py-1 text-amber-700 ring-1 ring-amber-200">
                  NASA could not be reached recently, so this list may be out of date.
                </p>
              )}
              <ul className="space-y-1">
                {p.fires.sources.map((src) => (
                  <li key={src.id} className="flex items-center gap-1.5">
                    {src.no_data ? <MinusCircle className="h-3 w-3 text-slate-400" /> : src.ok ? <CheckCircle2 className="h-3 w-3 text-emerald-600" /> : <XCircle className="h-3 w-3 text-red-500" />}
                    <span className="flex-1">{src.label}</span>
                    <span className="tabular-nums">{src.no_data ? "no data from NASA" : src.ok ? `${src.detections_india.toLocaleString("en-IN")} in India` : "unavailable"}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 leading-snug">
                Counts cover the last 5 days of each feed. The server re-checks NASA every {p.fires.cache_minutes} minutes.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function HistoryTab({ region, history, onHistoryRetry, year, onYear }: Props) {
  const { tx } = useLang();
  const h = history?.regions[region.id];
  const data = useMemo(() => {
    if (!h || !history) return null;
    const y0 = Number(history.first_date.slice(0, 4));
    const y1 = Number(history.last_date.slice(0, 4));
    const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).map((y) => {
      let inside = 0, ring = 0;
      for (let m = 1; m <= 12; m++) {
        const k = `${y}-${String(m).padStart(2, "0")}`;
        inside += h.monthly.inside[k] ?? 0;
        ring += h.monthly.ring[k] ?? 0;
      }
      return { y, inside, ring };
    });
    const months = MONTHS.map((_, i) => {
      const mm = String(i + 1).padStart(2, "0");
      let inside = 0;
      for (const [k, v] of Object.entries(h.monthly.inside)) if (k.endsWith(`-${mm}`)) inside += v;
      return inside;
    });
    return { years, months };
  }, [h, history]);

  if (!history && onHistoryRetry) return (
    <div role="alert" className="m-4 rounded-lg bg-red-50 p-3 text-[12.5px] text-red-700">
      {tx("Could not load past fires")}. <button onClick={onHistoryRetry} className="font-semibold underline">{tx("Try again")}</button>
    </div>
  );
  if (!history) return <div className="m-4 h-40 animate-pulse rounded-lg bg-slate-100" />;
  if (!h || !data) return <p className="p-4 text-[12px] text-slate-500">No archive data for this area.</p>;

  const maxY = Math.max(1, ...data.years.map((d) => d.inside + d.ring));
  const maxM = Math.max(1, ...data.months);
  const peak = data.months.indexOf(Math.max(...data.months));
  const seasonal = h.inside >= MIN_SEASON_FIRES;
  const lastMonth = Number(history.last_date.slice(5, 7));

  return (
    <div className="space-y-4 p-4">
      <div className="grid grid-cols-2 gap-2">
        <Kpi label="Fires inside (all years)" value={h.inside.toLocaleString("en-IN")} tone="red" />
        <Kpi label={`Within ${history.ring_km} km outside`} value={h.ring.toLocaleString("en-IN")} tone="amber" />
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <p className="text-[12px] font-semibold text-slate-800">{tx("Fires per year")}</p>
          {year !== null && (
            <button onClick={() => onYear(null)} className="text-[11px] font-semibold text-emerald-700 hover:underline">{tx("Show all years")}</button>
          )}
        </div>
        <div className="flex h-[120px] items-end gap-1.5" role="list">
          {data.years.map((d) => {
            const sel = year === d.y;
            const dim = year !== null && !sel;
            return (
              <button
                key={d.y}
                role="listitem"
                onClick={() => onYear(sel ? null : d.y)}
                title={`${d.y}: ${d.inside} inside, ${d.ring} in watch ring${d.y === Number(history.last_date.slice(0, 4)) && lastMonth < 12 ? ` (data to ${MONTHS[lastMonth - 1]})` : ""}`}
                className={`group flex h-full flex-1 flex-col justify-end ${dim ? "opacity-35" : ""}`}
              >
                <span className="mb-0.5 text-center text-[9.5px] tabular-nums text-slate-500">{d.inside + d.ring}</span>
                <span className="w-full shrink-0 rounded-t-sm bg-amber-300" style={{ height: (d.ring / maxY) * YEAR_BAR_PX }} />
                <span className={`w-full shrink-0 ${sel ? "bg-red-700" : "bg-red-500 group-hover:bg-red-600"}`} style={{ height: (d.inside / maxY) * YEAR_BAR_PX }} />
                <span className="mt-1 text-center text-[10px] text-slate-500">{String(d.y).slice(2)}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-3 text-[10.5px] text-slate-500">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-red-500" />Inside</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-300" />Watch ring</span>
          <span className="ml-auto">Click a year to map it</span>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-semibold text-slate-800">Fire season (inside, all years)</p>
        <div className="flex h-[70px] items-end gap-1">
          {data.months.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col justify-end" title={`${MONTHS[i]}: ${v} fires`}>
              <span className={`w-full shrink-0 rounded-t-sm ${seasonal && i === peak ? "bg-red-600" : "bg-slate-300"}`} style={{ height: (v / maxM) * MONTH_BAR_PX, minHeight: v ? 2 : 0 }} />
              <span className="mt-1 text-center text-[9.5px] text-slate-500">{MONTHS[i][0]}</span>
            </div>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500">
          {seasonal ? <>Most fires happen in <b className="text-slate-700">{MONTHS[peak]}</b>.</>
            : <>{tx("Too few fires inside to show a season")}: {h.inside}</>}
        </p>
      </div>

      <p className="text-[10.5px] leading-relaxed text-slate-400">
        {history.source}, {history.first_date} to {history.last_date}. One point = one 375 m satellite pixel with a fire.
      </p>
    </div>
  );
}

function DetailsTab({ region }: Props) {
  const { tx } = useLang();
  const [w, s, e, n] = region.bbox;
  return (
    <div className="space-y-4 p-4">
      {!region.official && (
        <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-[11.5px] text-amber-800 ring-1 ring-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>OpenStreetMap has no official boundary here, so the fence is the research study rectangle. Treat it as approximate.</p>
        </div>
      )}
      <div>
        <p className="mb-1.5 text-[12px] font-semibold text-slate-800">{tx("Geo-fences")}</p>
        <table className="w-full text-[11.5px]">
          <thead>
            <tr className="text-left text-[10.5px] text-slate-400">
              <th className="pb-1 font-medium">Fence</th>
              <th className="pb-1 text-right font-medium">{tx("Area")}</th>
              <th className="pb-1 text-right font-medium">Border</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {region.zones.features.map((f) => (
              <tr key={f.properties.id}>
                <td className="py-1.5 pr-2">
                  <p className="font-semibold text-slate-800">{f.properties.name}</p>
                  <p className="text-[10.5px] text-slate-500">{f.properties.kind_label}</p>
                </td>
                <td className="py-1.5 text-right tabular-nums text-slate-700">{f.properties.area_km2.toLocaleString("en-IN")} km²</td>
                <td className="py-1.5 text-right tabular-nums text-slate-700">{f.properties.perimeter_km.toLocaleString("en-IN")} km</td>
              </tr>
            ))}
            <tr>
              <td className="py-1.5 pr-2">
                <p className="font-semibold text-slate-800">Watch ring</p>
                <p className="text-[10.5px] text-slate-500">{region.ring_km} km band outside the fence</p>
              </td>
              <td className="py-1.5 text-right tabular-nums text-slate-700">{region.ring_area_km2.toLocaleString("en-IN")} km²</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11.5px]">
        <dt className="text-slate-500">{tx("State")}</dt><dd className="text-right text-slate-800">{region.state}</dd>
        <dt className="text-slate-500">{tx("Elevation")}</dt><dd className="text-right text-slate-800">{region.elevation_m[0]}–{region.elevation_m[1]} m (SRTM)</dd>
        <dt className="text-slate-500">Latitude</dt><dd className="text-right font-mono text-slate-800">{s.toFixed(3)}°–{n.toFixed(3)}° N</dd>
        <dt className="text-slate-500">Longitude</dt><dd className="text-right font-mono text-slate-800">{w.toFixed(3)}°–{e.toFixed(3)}° E</dd>
        <dt className="text-slate-500">{tx("Boundary")}</dt><dd className="text-right text-slate-800">{region.boundary_source}</dd>
      </dl>
      <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600 ring-1 ring-slate-200/70">
        <p className="mb-1 font-semibold text-slate-700">How the geo-fence works</p>
        <p>
          Every few minutes the server downloads fire points from four NASA satellite feeds. Each point is tested against the
          fence polygons. Points inside are marked red; points up to {region.ring_km} km outside are marked amber. Areas and
          distances are measured on the ground in kilometres.
        </p>
      </div>
    </div>
  );
}

export default function InsightPanel(p: Props) {
  const { tx } = useLang();
  const [tab, setTab] = useState<Tab>("live");
  const liveCount = p.fires?.detections.filter((d) => d.region_id === p.region.id).length;
  const tabs: { id: Tab; label: string }[] = [
    { id: "live", label: "Live fires" },
    { id: "history", label: "History" },
    { id: "details", label: "Area details" },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="border-b border-slate-200 px-4 pt-3.5">
        <p className="truncate text-[14px] font-bold text-slate-900">{p.region.name}</p>
        <p className="text-[11.5px] text-slate-500">{p.region.state}</p>
        <div className="mt-2.5 flex gap-4" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px flex items-center gap-1 border-b-2 pb-2 text-[12px] font-semibold transition-colors ${
                tab === t.id ? "border-emerald-600 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              {tx(t.label)}
              {t.id === "live" && liveCount ? (
                <span className="flex items-center gap-0.5 rounded-full bg-red-100 px-1.5 text-[10px] font-bold text-red-700">
                  <Flame className="h-2.5 w-2.5" />{liveCount}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {tab === "live" ? <LiveTab {...p} /> : tab === "history" ? <HistoryTab {...p} /> : <DetailsTab {...p} />}
      </div>
    </div>
  );
}
