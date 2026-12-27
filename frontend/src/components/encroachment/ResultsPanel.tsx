"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, Download, Info, Loader2, RotateCcw } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import EnglishNote from "@/components/ui/english-note";
import {
  ha, type Analysis, type ChangeKey, type Filters, type Patch,
} from "@/lib/encroachment";
import { notForestBefore } from "./InfoCard";

type Tab = "summary" | "patches" | "method";

/** Fields that older result files do not have. */
type Extra = { warning?: string | null };
type OtherLoss = { other_loss_inside_ha?: number; other_loss_ring_ha?: number };

interface Props {
  regionId: string | null;
  analysis: Analysis | undefined;
  status: "pending" | "error" | "success";
  fetching: boolean;
  error?: string;
  onRetry: () => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  visible: Patch[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const CONF_STYLE = {
  high: "bg-red-50 text-red-700 ring-red-200",
  medium: "bg-amber-50 text-amber-700 ring-amber-200",
  low: "bg-slate-100 text-slate-600 ring-slate-200",
};

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const { tx } = useLang();
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200/70">
      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{tx(label)}</p>
      <p className="text-[18px] font-bold tabular-nums tracking-tight text-slate-900">{value}</p>
      {sub && <p className="text-[11px] leading-snug text-slate-500">{sub}</p>}
    </div>
  );
}

function save(name: string, type: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const fileName = (a: Analysis, region: string) => `${region}_change_${a.before.year}_${a.after.year}`;

function downloadGeojson(a: Analysis, region: string) {
  save(`${fileName(a, region)}.geojson`, "application/geo+json", JSON.stringify({
    type: "FeatureCollection", name: `${region} ${a.before.year}-${a.after.year} forest change`,
    source: "Sentinel-2 L2A yearly composites; see the method on the land cover change page",
    features: a.features.features,
  }));
}

function downloadCsv(a: Analysis, region: string) {
  const cols = ["id", "label", "zone", "area_ha", "pixels", "lat", "lon", "confidence", "agreement",
    "lc_before", "lc_after", "ndvi_before", "ndvi_after", "d_ndvi", "d_nbr", "d_bsi", "inside_pct"];
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = a.features.features.map((f) => cols.map((c) => cell((f.properties as unknown as Record<string, unknown>)[c])).join(","));
  save(`${fileName(a, region)}.csv`, "text/csv", [cols.join(","), ...rows].join("\n"));
}

function Summary({ a, regionId, filters, onFilters }: { a: Analysis; regionId: string; filters: Filters; onFilters: (f: Filters) => void }) {
  const { tx } = useLang();
  const s: Analysis["summary"] & OtherLoss = a.summary;
  const warning = (a as Analysis & Extra).warning;
  const forestRow = a.transitions_ha[0] ?? [];
  const forestTo = a.land_cover_classes.map((c, i) => ({ c, v: forestRow[i] ?? 0 })).filter((x, i) => i !== 0 && x.v >= 1).sort((x, y) => y.v - x.v);
  const lcMax = Math.max(1, ...a.land_cover.flatMap((l) => [l.before_ha, l.after_ha]));
  const toggleClass = (k: ChangeKey) =>
    onFilters({ ...filters, classes: filters.classes.includes(k) ? filters.classes.filter((c) => c !== k) : [...filters.classes, k] });
  const partial = [a.before, a.after].filter((y) => !y.complete_year);

  return (
    <div className="space-y-4">
      {warning && (
        <p role="note" className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}
        </p>
      )}
      {partial.length > 0 && (
        <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {partial.map((y) => `${y.year} covers only ${y.period}`).join("; ")}. Comparing a part year with a full year can show seasonal differences as change.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Kpi label="Forest loss inside" value={ha(s.loss_inside_ha)} sub={s.loss_inside_pct !== null ? `${s.loss_inside_pct}% of measured area` : undefined} />
        <Kpi label="Loss patches inside" value={s.loss_patches_inside.toLocaleString("en-IN")} sub={`${s.high_confidence_patches.toLocaleString("en-IN")} high confidence (all zones)`} />
        <Kpi label="Forest cover" value={ha(s.forest_after_ha)} sub={`${s.forest_after_ha >= s.forest_before_ha ? "+" : "−"}${ha(Math.abs(s.forest_after_ha - s.forest_before_ha))} since ${a.before.year}`} />
        <Kpi label={`Loss in ${a.method.ring_m / 1000} km ring`} value={ha(s.loss_ring_ha)} sub={`${s.loss_patches_ring.toLocaleString("en-IN")} patches outside the boundary`} />
        {s.other_loss_inside_ha !== undefined && (
          <div className="col-span-2">
            <Kpi label="Other loss inside" value={ha(s.other_loss_inside_ha)}
              sub={`New built-up area or burn scars on land that was not forest in ${a.before.year}${s.other_loss_ring_ha !== undefined ? `; ${ha(s.other_loss_ring_ha)} more in the ring` : ""}. Not counted as forest loss.`} />
          </div>
        )}
      </div>

      <section>
        <h3 className="mb-1.5 text-[12.5px] font-semibold text-slate-800">{tx("Change types")} <span className="font-normal text-slate-400">(click to show or hide on the map)</span></h3>
        <table className="w-full text-[12px] tabular-nums">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wide text-slate-500">
              <th className="py-1 font-semibold">{tx("Type")}</th>
              <th className="py-1 pl-2 text-right font-semibold">{tx("Inside ha")}</th>
              <th className="py-1 pl-2 text-right font-semibold">{tx("Ring ha")}</th>
              <th className="py-1 pl-2 text-right font-semibold">{tx("Patches")}</th>
            </tr>
          </thead>
          <tbody>
            {a.classes.map((c) => {
              const on = filters.classes.includes(c.key);
              return (
                <tr key={c.key} onClick={() => toggleClass(c.key)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${on ? "" : "opacity-45"}`}>
                  <td className="py-1.5">
                    <span className="flex items-center gap-2">
                      <input type="checkbox" readOnly checked={on} className="h-3.5 w-3.5 accent-slate-700" aria-label={`Show ${c.label}`} />
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
                      <span className="text-slate-700">{tx(c.label)}</span>
                    </span>
                  </td>
                  <td className="py-1.5 pl-2 text-right text-slate-700">{c.pixel_area_inside_ha.toLocaleString("en-IN", { maximumFractionDigits: 1 })}</td>
                  <td className="py-1.5 pl-2 text-right text-slate-500">{c.pixel_area_ring_ha.toLocaleString("en-IN", { maximumFractionDigits: 1 })}</td>
                  <td className="py-1.5 pl-2 text-right text-slate-500">{c.patches_inside + c.patches_ring}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-1 text-[11px] leading-snug text-slate-400">Areas count every changed pixel; patches are groups of at least {a.method.min_patch_ha} ha.{s.other_loss_inside_ha !== undefined && " Built-up and burn rows also include land that was not forest."}</p>
      </section>

      <section>
        <h3 className="mb-1.5 text-[12.5px] font-semibold text-slate-800">{tx("Land cover inside the boundary")}</h3>
        <div className="space-y-1.5">
          {a.land_cover.filter((l) => l.before_ha + l.after_ha > 0).map((l) => (
            <div key={l.class} className="text-[11.5px]">
              <div className="flex justify-between text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: l.color }} />{tx(l.class)}</span>
                <span className="tabular-nums">{ha(l.before_ha)} → <b className="text-slate-800">{ha(l.after_ha)}</b></span>
              </div>
              <div className="mt-0.5 space-y-px">
                <div className="h-1 rounded-full opacity-45" style={{ width: `${(l.before_ha / lcMax) * 100}%`, background: l.color }} />
                <div className="h-1 rounded-full" style={{ width: `${(l.after_ha / lcMax) * 100}%`, background: l.color }} />
              </div>
            </div>
          ))}
        </div>
        {forestTo.length > 0 && (
          <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600">
            Forest in {a.before.year} that became: {forestTo.map((x) => `${x.c.toLowerCase()} ${ha(x.v)}`).join(", ")}.
          </p>
        )}
      </section>

      <section className="rounded-xl bg-slate-50 p-3 text-[11.5px] leading-relaxed text-slate-600 ring-1 ring-slate-200/70">
        <h3 className="mb-1 text-[12px] font-semibold text-slate-800">{tx("Data quality")}</h3>
        <ul className="space-y-0.5">
          <li>Imagery covers <b>{s.imagery_coverage_pct ?? "—"}%</b> of the {ha(s.reserve_area_ha)} boundary; <b>{s.clear_pixels_pct ?? "—"}%</b> of that had clear pixels in both years.</li>
          <li>Images: {a.before.period} and {a.after.period} (Sentinel-2, yearly median).</li>
          {a.model.oob_agreement !== null && (
            <li>Land-cover model agrees with its WorldCover training labels on <b>{Math.round(a.model.oob_agreement * 100)}%</b> of held-out samples. This is not a field accuracy.</li>
          )}
          <li>Computed {new Date(a.computed_at).toLocaleDateString("en-IN")} in {a.compute_seconds}s.</li>
        </ul>
      </section>

      <div className="flex gap-2">
        <button onClick={() => downloadGeojson(a, regionId)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[12.5px] font-semibold text-white hover:bg-slate-700">
          <Download className="h-3.5 w-3.5" /> GeoJSON
        </button>
        <button onClick={() => downloadCsv(a, regionId)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-200">
          <Download className="h-3.5 w-3.5" /> {tx("CSV table")}
        </button>
      </div>
    </div>
  );
}

function PatchList({ a, filters, onFilters, visible, selectedId, onSelect }: {
  a: Analysis; filters: Filters; onFilters: (f: Filters) => void; visible: Patch[]; selectedId: string | null; onSelect: (id: string) => void;
}) {
  const { tx } = useLang();
  const [limit, setLimit] = useState(100);
  const total = a.features.features.length;
  const sel = "rounded-md border border-slate-200 bg-white px-2 py-1 text-[12px] text-slate-700";
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        <select className={sel} value={filters.zone} onChange={(e) => onFilters({ ...filters, zone: e.target.value as Filters["zone"] })} aria-label="Zone">
          <option value="all">Inside + ring</option>
          <option value="inside">Inside boundary</option>
          <option value="ring">Ring only</option>
        </select>
        <select className={sel} value={filters.confidence} onChange={(e) => onFilters({ ...filters, confidence: e.target.value as Filters["confidence"] })} aria-label="Confidence">
          <option value="all">Any confidence</option>
          <option value="medium">Medium or high</option>
          <option value="high">High only</option>
        </select>
        <select className={sel} value={filters.minArea} onChange={(e) => onFilters({ ...filters, minArea: Number(e.target.value) })} aria-label="Minimum area">
          {[0.5, 1, 2, 5, 10, 25].map((v) => <option key={v} value={v}>≥ {v} ha</option>)}
        </select>
      </div>
      <p className="text-[11.5px] text-slate-500">
        Showing <b>{visible.length.toLocaleString("en-IN")}</b> of {total.toLocaleString("en-IN")} patches, largest first. Change types are set on the Summary tab.
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
        {visible.slice(0, limit).map(({ properties: p }) => (
          <li key={p.id}>
            <button onClick={() => onSelect(p.id)} className={`flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50 ${p.id === selectedId ? "bg-emerald-50" : ""}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-slate-800">{tx(p.label)}</span>
                <span className="block text-[11px] text-slate-500">{p.id} · {p.zone === "inside" ? "inside" : "ring"}{notForestBefore(p) && " · not forest before"} · NDVI {p.ndvi_before.toFixed(2)} → {p.ndvi_after.toFixed(2)}</span>
              </span>
              <span className="text-right">
                <span className="block text-[12.5px] font-semibold tabular-nums text-slate-800">{p.area_ha.toFixed(1)} ha</span>
                {p.confidence && <span className={`inline-block rounded px-1.5 text-[10px] font-semibold ring-1 ${CONF_STYLE[p.confidence]}`}>{p.confidence}</span>}
              </span>
            </button>
          </li>
        ))}
        {visible.length === 0 && <li className="px-3 py-6 text-center text-[12.5px] text-slate-500">No patches match these filters.</li>}
      </ul>
      {visible.length > limit && (
        <button onClick={() => setLimit((l) => l + 200)} className="w-full rounded-lg bg-slate-100 py-2 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-200">
          Show more ({(visible.length - limit).toLocaleString("en-IN")} left)
        </button>
      )}
    </div>
  );
}

function MethodTab({ a }: { a: Analysis }) {
  const m = a.method;
  return (
    <div className="space-y-3 text-[12px] leading-relaxed text-slate-600">
      <p><b className="text-slate-800">Imagery.</b> {m.imagery}. {m.composite}</p>
      <div>
        <b className="text-slate-800">Indices.</b>
        <ul className="mt-0.5 list-disc pl-4">{Object.values(m.indices).map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <p><b className="text-slate-800">Land cover.</b> {m.land_cover}</p>
      <div>
        <b className="text-slate-800">Change rules</b> (only inside the boundary and a {m.ring_m / 1000} km ring):
        <ul className="mt-0.5 list-disc pl-4">{m.change_rules.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      {(a.summary as OtherLoss).other_loss_inside_ha !== undefined && (
        <p><b className="text-slate-800">Forest loss.</b> Counts only ground that was forest in the earlier year. New built-up area and burn scars on other land are listed as other loss.</p>
      )}
      <p><b className="text-slate-800">Confidence.</b> {m.signal_agreement}</p>
      <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-800"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{m.limits}</p>
    </div>
  );
}

export default function ResultsPanel(props: Props) {
  const { analysis: a, status, fetching, error, onRetry, regionId } = props;
  const { tx } = useLang();
  const [tab, setTab] = useState<Tab>("summary");
  // null = not toggled yet: CSS decides (folded on phones, open on larger screens).
  const [open, setOpen] = useState<boolean | null>(null);
  const body = open === null ? "hidden sm:flex" : open ? "flex" : "hidden";

  return (
    <div className="pointer-events-auto flex min-h-0 max-h-full w-[22rem] max-w-full flex-col overflow-hidden rounded-2xl bg-white/97 shadow-xl shadow-slate-900/15 ring-1 ring-slate-200/80 backdrop-blur">
      <button
        onClick={() => setOpen((o) => !(o ?? window.matchMedia("(min-width: 640px)").matches))}
        className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-left hover:bg-slate-50"
        aria-expanded={open ?? undefined}
      >
        <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500">{tx("Results")}</span>
        {a && <span className="text-[12px] text-slate-400">{a.before.year} → {a.after.year}</span>}
        <ChevronDown className={`ml-auto h-4 w-4 text-slate-400 transition-transform ${open === null ? "sm:rotate-180" : open ? "rotate-180" : ""}`} />
      </button>

      <div className={`${body} min-h-0 flex-1 flex-col`}>
        <div className="flex gap-1 border-b border-slate-100 px-2 pt-1.5" role="tablist">
          {(["summary", "patches", "method"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`rounded-t-lg px-3 py-1.5 text-[12.5px] font-semibold capitalize transition-colors ${tab === t ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-800"}`}>
              {tx(t[0].toUpperCase() + t.slice(1))}{t === "patches" && a ? ` (${props.visible.length})` : ""}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {status === "pending" && (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
              <p className="text-[13px] font-semibold text-slate-700">{tx("Loading the results…")}</p>
              <p className="text-[12px] leading-relaxed text-slate-500">Saved results for this pair of years.</p>
            </div>
          )}
          {status === "error" && (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <AlertTriangle className="h-6 w-6 text-amber-500" />
              <p className="text-[13px] text-slate-700">{tx(error || "Could not load")}</p>
              <button onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-slate-700">
                <RotateCcw className="h-3.5 w-3.5" /> {tx("Try again")}
              </button>
            </div>
          )}
          {status === "success" && a && regionId && (
            <div className={fetching ? "opacity-60 transition-opacity" : ""}>
              <EnglishNote className="mb-2" />
              {tab === "summary" && <Summary a={a} regionId={regionId} filters={props.filters} onFilters={props.onFilters} />}
              {tab === "patches" && <PatchList a={a} filters={props.filters} onFilters={props.onFilters} visible={props.visible} selectedId={props.selectedId} onSelect={props.onSelect} />}
              {tab === "method" && <MethodTab a={a} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
