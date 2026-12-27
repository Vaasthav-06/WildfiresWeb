"use client";

import { ExternalLink, Loader2, MapPin, X } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { INDEX_LABEL, signed, type IndexKey, type PatchProps, type PointInfo } from "@/lib/encroachment";

/** Built-up or burned ground that was not forest before (older result files do not say). */
export const notForestBefore = (p: PatchProps & { was_forest?: boolean }) => p.is_loss && p.was_forest === false;

const SHELL = "pointer-events-auto w-[22rem] max-w-full rounded-2xl bg-white/97 p-4 shadow-xl shadow-slate-900/20 ring-1 ring-slate-200/80 backdrop-blur animate-in fade-in slide-in-from-bottom-2 duration-200";

function copernicus(lat: number, lon: number, year: number) {
  return `https://browser.dataspace.copernicus.eu/?zoom=15&lat=${lat}&lng=${lon}&themeId=DEFAULT-THEME&datasetId=S2_L2A_CDAS` +
    `&fromTime=${year}-01-01T00%3A00%3A00.000Z&toTime=${year}-12-31T23%3A59%3A59.999Z&layerId=1_TRUE_COLOR`;
}

function Links({ lat, lon, before, after }: { lat: number; lon: number; before: number; after: number }) {
  const cls = "inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11.5px] font-semibold text-slate-700 hover:bg-slate-200";
  return (
    <div className="flex flex-wrap gap-1.5">
      <a className={cls} target="_blank" rel="noopener noreferrer" href={copernicus(lat, lon, before)}><ExternalLink className="h-3 w-3" />Sentinel-2 {before}</a>
      <a className={cls} target="_blank" rel="noopener noreferrer" href={copernicus(lat, lon, after)}><ExternalLink className="h-3 w-3" />Sentinel-2 {after}</a>
      <a className={cls} target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/@${lat},${lon},800m/data=!3m1!1e3`}><MapPin className="h-3 w-3" />Google Maps</a>
    </div>
  );
}

export function PatchCard({ p, before, after, onClose }: { p: PatchProps; before: number; after: number; onClose: () => void }) {
  const { tx } = useLang();
  const rows: [string, string][] = [
    ["Area", `${p.area_ha.toFixed(2)} ha (${p.pixels.toLocaleString("en-IN")} pixels of about ${Math.round(Math.sqrt((p.area_ha * 10_000) / p.pixels))} m)`],
    ["Where", p.zone === "inside" ? `Inside the boundary (${p.inside_pct}%)` : `Outside, within the ring (${p.inside_pct}% inside)`],
    ["Land cover", `${tx(p.lc_before)} → ${tx(p.lc_after)}`],
    ["NDVI", `${p.ndvi_before.toFixed(3)} → ${p.ndvi_after.toFixed(3)} (${signed(p.d_ndvi)})`],
    ["NBR / BSI change", `${signed(p.d_nbr)} / ${signed(p.d_bsi)}`],
    ["Centre", `${p.lat.toFixed(5)}° N, ${p.lon.toFixed(5)}° E`],
  ];
  if (p.confidence) rows.splice(1, 0, ["Confidence", `${p.confidence} (${p.agreement} of 5 loss signals agree on average)`]);
  return (
    <div className={SHELL} role="dialog" aria-label={`Patch ${p.id}`}>
      <div className="mb-2 flex items-start gap-2">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-sm" style={{ background: p.color }} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-bold text-slate-900">{tx(p.label)}</h3>
          <p className="text-[11.5px] text-slate-500">Patch {p.id} · {before} → {after}</p>
        </div>
        <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <dl className="mb-2.5 space-y-0.5 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-2"><dt className="w-28 shrink-0 text-slate-500">{k}</dt><dd className="tabular-nums text-slate-800">{v}</dd></div>
        ))}
      </dl>
      {notForestBefore(p) && (
        <p className="mb-2.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11.5px] leading-snug text-slate-700">
          Most of this patch was not forest in {before}, so it is not counted as forest loss.
        </p>
      )}
      {p.class === "water" && (
        <p className="mb-2.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11.5px] leading-snug text-sky-800">
          Water was present here in one of the years (a reservoir, wetland or river that rises and falls). This is not counted
          as forest loss. Land-cover labels are less reliable on ground that is sometimes under water.
        </p>
      )}
      <Links lat={p.lat} lon={p.lon} before={before} after={after} />
      <p className="mt-2 text-[10.5px] leading-snug text-slate-400">A candidate from satellite data. Check the images or visit the site before acting on it.</p>
    </div>
  );
}

export function PointCard({ at, info, loading, error, before, after, onClose }: {
  at: { lat: number; lon: number }; info?: PointInfo; loading: boolean; error?: string; before: number; after: number; onClose: () => void;
}) {
  const keys: IndexKey[] = ["ndvi", "evi", "nbr", "ndmi", "bsi"];
  return (
    <div className={SHELL} role="dialog" aria-label="Pixel values">
      <div className="mb-2 flex items-start gap-2">
        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-bold text-slate-900">Pixel values</h3>
          <p className="text-[11.5px] tabular-nums text-slate-500">{at.lat.toFixed(5)}° N, {at.lon.toFixed(5)}° E{info ? ` · ${info.inside_reserve ? "inside" : "outside"} the boundary` : ""}</p>
        </div>
        <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      {loading && <p className="flex items-center gap-2 py-3 text-[12px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Reading the pixel…</p>}
      {error && <p className="py-2 text-[12px] text-amber-700">{error}</p>}
      {info && !info.before && !info.after && <p className="py-2 text-[12px] text-slate-600">This point is outside the satellite images of this reserve.</p>}
      {info && (info.before || info.after) && (
        <>
          <table className="mb-2 w-full text-[12px] tabular-nums">
            <thead><tr className="text-left text-[10.5px] uppercase tracking-wide text-slate-500"><th className="font-semibold">Index</th><th className="text-right font-semibold">{before}</th><th className="text-right font-semibold">{after}</th><th className="text-right font-semibold">Change</th></tr></thead>
            <tbody>
              {keys.map((k) => {
                const b = info.before?.[k] ?? null, a = info.after?.[k] ?? null;
                const d = a !== null && b !== null ? a - b : null;
                const bad = d !== null && (k === "bsi" ? d >= 0.05 : d <= -0.1);
                return (
                  <tr key={k} className="border-t border-slate-100">
                    <td className="py-0.5 text-slate-600" title={INDEX_LABEL[k].plain}>{INDEX_LABEL[k].name}</td>
                    <td className="py-0.5 text-right text-slate-700">{b?.toFixed(3) ?? "no data"}</td>
                    <td className="py-0.5 text-right text-slate-700">{a?.toFixed(3) ?? "no data"}</td>
                    <td className={`py-0.5 text-right font-semibold ${bad ? "text-red-600" : "text-slate-600"}`}>{d !== null ? signed(d) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {info.lc_before !== undefined && (
            <p className="mb-2 text-[12px] text-slate-700">
              {info.lc_before || info.lc_after
                ? <>Land cover: <b>{info.lc_before ?? "—"}</b> → <b>{info.lc_after ?? "—"}</b>{info.change ? ` · ${info.change}` : ""}</>
                : "Land cover not classified here (outside the boundary and its 1 km ring, or no clear pixel)."}
            </p>
          )}
          <Links lat={at.lat} lon={at.lon} before={before} after={after} />
        </>
      )}
    </div>
  );
}
