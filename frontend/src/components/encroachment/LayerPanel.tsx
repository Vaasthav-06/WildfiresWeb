"use client";

import { useState } from "react";
import { ChevronDown, Layers } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { INDEX_LABEL, gradient, type IndexKey, type Legend, type Overlay } from "@/lib/encroachment";

interface Props {
  overlay: Overlay;
  onOverlay: (o: Overlay) => void;
  opacity: number;
  onOpacity: (v: number) => void;
  swipe: boolean;
  onSwipe: (on: boolean) => void;
  showPatches: boolean;
  onShowPatches: (on: boolean) => void;
  legend: Legend | undefined;
  before: number | null;
  after: number | null;
  analysed: boolean;
}

const KINDS: { kind: Overlay["kind"]; label: string; hint: string }[] = [
  { kind: "none", label: "Satellite photo only", hint: "Esri basemap (recent, not the analysed years)" },
  { kind: "delta", label: "Index change", hint: "Before → after, red = loss" },
  { kind: "index", label: "Index of one year", hint: "Sentinel-2 yearly median" },
  { kind: "change", label: "Change classes", hint: "Every changed pixel" },
  { kind: "landcover", label: "Land cover", hint: "Random Forest map" },
];
const INDEX_KEYS: IndexKey[] = ["ndvi", "evi", "nbr", "ndmi", "bsi"];

function LegendBlock({ overlay, legend, before, after }: { overlay: Overlay; legend: Legend; before: number | null; after: number | null }) {
  const { tx } = useLang();
  if (overlay.kind === "index") {
    const s = legend.index[overlay.index];
    return (
      <div>
        <div className="h-2.5 rounded-full" style={{ background: gradient(s.stops) }} />
        <div className="mt-0.5 flex justify-between text-[10.5px] tabular-nums text-slate-500"><span>{s.min}</span><span>{INDEX_LABEL[overlay.index].name}</span><span>{s.max}</span></div>
      </div>
    );
  }
  if (overlay.kind === "delta") {
    const r = legend.delta.range;
    return (
      <div>
        <div className="h-2.5 rounded-full" style={{ background: gradient(legend.delta.stops) }} />
        <div className="mt-0.5 flex justify-between text-[10.5px] text-slate-500"><span>gain {r}</span><span>no change</span><span>loss {r}</span></div>
        <p className="mt-0.5 text-[10.5px] text-slate-400">{INDEX_LABEL[overlay.index].name} {before} → {after}; changes under {legend.delta.floor} are faded.</p>
      </div>
    );
  }
  const items = overlay.kind === "landcover" ? legend.land_cover.map((l) => ({ k: l.class, label: tx(l.class.replace("Settlement/construction", "Built-up")), color: l.color }))
    : overlay.kind === "change" ? legend.change.map((c) => ({ k: c.key, label: tx(c.label), color: c.color })) : [];
  if (!items.length) return null;
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
      {items.map((i) => (
        <span key={i.k} className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-600" title={i.label}><span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: i.color }} /><span className="truncate">{i.label}</span></span>
      ))}
    </div>
  );
}

export default function LayerPanel(p: Props) {
  const { tx } = useLang();
  const [open, setOpen] = useState<boolean | null>(null);
  const body = open === null ? "hidden sm:block" : open ? "block" : "hidden";
  const o = p.overlay;
  const index: IndexKey = o.kind === "index" || o.kind === "delta" ? o.index : "ndvi";
  const year = o.kind === "index" || o.kind === "landcover" ? o.year : "after";
  const canSwipe = o.kind === "index" || o.kind === "landcover";
  const pick = (kind: Overlay["kind"]) => {
    if (kind === "none" || kind === "change") p.onOverlay({ kind });
    else if (kind === "delta") p.onOverlay({ kind, index });
    else if (kind === "index") p.onOverlay({ kind, index, year });
    else p.onOverlay({ kind, year });
  };

  return (
    <div className="pointer-events-auto flex min-h-0 w-[16.5rem] flex-col overflow-hidden rounded-2xl bg-white/97 shadow-xl shadow-slate-900/15 ring-1 ring-slate-200/80 backdrop-blur">
      <button onClick={() => setOpen((v) => !(v ?? window.matchMedia("(min-width: 640px)").matches))} aria-expanded={open ?? undefined}
        className="flex w-full shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-left hover:bg-slate-50">
        <Layers className="h-4 w-4 text-slate-500" />
        <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500">{tx("Map layers")}</span>
        <ChevronDown className={`ml-auto h-4 w-4 text-slate-400 transition-transform ${open === null ? "sm:rotate-180" : open ? "rotate-180" : ""}`} />
      </button>
      <div className={`${body} min-h-0 space-y-2.5 overflow-y-auto p-3`}>
        <fieldset className="space-y-0.5">
          <legend className="sr-only">Overlay</legend>
          {KINDS.map((k) => {
            const disabled = (k.kind === "change" || k.kind === "landcover") && !p.analysed;
            return (
              <label key={k.kind} className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1 ${o.kind === k.kind ? "bg-slate-100" : "hover:bg-slate-50"} ${disabled ? "cursor-not-allowed opacity-40" : ""}`}>
                <input type="radio" name="overlay" aria-label={k.label} className="mt-0.5 accent-emerald-600" checked={o.kind === k.kind} disabled={disabled} onChange={() => pick(k.kind)} />
                <span>
                  <span className="block text-[12.5px] font-semibold text-slate-800">{tx(k.label)}</span>
                  <span className="block text-[11px] text-slate-500">{k.hint}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        {(o.kind === "index" || o.kind === "delta") && (
          <div className="flex flex-wrap gap-1">
            {INDEX_KEYS.map((k) => (
              <button key={k} onClick={() => p.onOverlay(o.kind === "delta" ? { kind: "delta", index: k } : { kind: "index", index: k, year })}
                title={INDEX_LABEL[k].plain}
                className={`rounded-md px-2 py-1 text-[11.5px] font-semibold ${index === k ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                {INDEX_LABEL[k].name}
              </button>
            ))}
            <p className="w-full text-[11px] text-slate-500">{INDEX_LABEL[index].plain}</p>
          </div>
        )}

        {canSwipe && (
          <div className="space-y-1.5">
            {!p.swipe && (
              <div className="flex gap-1">
                {(["before", "after"] as const).map((y) => (
                  <button key={y} onClick={() => p.onOverlay(o.kind === "index" ? { kind: "index", index, year: y } : { kind: "landcover", year: y })}
                    className={`flex-1 rounded-md px-2 py-1 text-[12px] font-semibold ${year === y ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                    {y === "before" ? p.before : p.after}
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-[12px] font-medium text-slate-700">
              <input type="checkbox" className="accent-emerald-600" checked={p.swipe} onChange={(e) => p.onSwipe(e.target.checked)} />
              Compare {p.before} | {p.after} with a slider
            </label>
          </div>
        )}

        {o.kind !== "none" && (
          <label className="block text-[11.5px] text-slate-600">
            {tx("Opacity")} {Math.round(p.opacity * 100)}%
            <input type="range" min={0.2} max={1} step={0.05} value={p.opacity} onChange={(e) => p.onOpacity(Number(e.target.value))} className="mt-0.5 w-full accent-emerald-600" />
          </label>
        )}

        <label className="flex items-center gap-2 border-t border-slate-100 pt-2.5 text-[12px] font-medium text-slate-700">
          <input type="checkbox" className="accent-emerald-600" checked={p.showPatches} onChange={(e) => p.onShowPatches(e.target.checked)} />
          {tx("Show change patches (outlines)")}
        </label>

        {p.legend && o.kind !== "none" && (
          <div className="border-t border-slate-100 pt-2.5">
            <LegendBlock overlay={o} legend={p.legend} before={p.before} after={p.after} />
          </div>
        )}
      </div>
    </div>
  );
}
