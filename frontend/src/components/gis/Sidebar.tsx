"use client";

import { Flame, Layers, Map as MapIcon, ShieldCheck } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import EnglishNote from "@/components/ui/english-note";
import {
  BASEMAPS, LAYERS,
  type Basemap, type FenceRegion, type HistoryIndex, type LayerKey, type RegionLive,
} from "@/lib/geofence";

interface Props {
  regions: FenceRegion[];
  regionId: string;
  onRegion: (id: string) => void;
  live: Record<string, RegionLive> | null;
  liveError: boolean;
  history: HistoryIndex | undefined;
  layers: Record<LayerKey, boolean>;
  onToggle: (k: LayerKey) => void;
  counts: Partial<Record<LayerKey, number>>;
  basemap: Basemap;
  onBasemap: (b: Basemap) => void;
}

function Section({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  const { tx } = useLang();
  return (
    <section className="border-b border-slate-200 px-4 py-3.5">
      <h2 className="mb-2.5 flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
        <Icon className="h-3.5 w-3.5" /> {tx(title)}
      </h2>
      {children}
    </section>
  );
}

export default function Sidebar(p: Props) {
  const { tx } = useLang();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-white">
      <div className="border-b border-slate-200 px-4 py-4">
        <h1 className="text-[16px] font-bold tracking-tight text-slate-900">{tx("Reserve Fire Alerts")}</h1>
        <p className="mt-0.5 text-[12px] leading-snug text-slate-500">
          Real park borders, a {p.regions[0]?.ring_km ?? 5} km watch ring and live NASA fire detections.
        </p>
        <EnglishNote className="mt-1" />
      </div>

      <Section title="Monitored areas" icon={ShieldCheck}>
        <ul className="space-y-1">
          {p.regions.map((r) => {
            const l = p.live?.[r.id];
            const active = r.id === p.regionId;
            const total = l ? l.inside + l.ring : null;
            // area of the fence that carries the region's own name (e.g. the national park, not the larger tiger reserve)
            const main = r.zones.features.find((f) => f.properties.name === r.name) ?? r.zones.features[0];
            const area = main?.properties.area_km2 ?? 0;
            return (
              <li key={r.id}>
                <button
                  onClick={() => p.onRegion(r.id)}
                  aria-pressed={active}
                  className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active ? "bg-emerald-50 ring-1 ring-emerald-200" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-[12.5px] font-semibold ${active ? "text-emerald-900" : "text-slate-800"}`}>{r.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {r.state} · {area.toLocaleString("en-IN")} km²{r.official ? "" : " · approx."}
                    </p>
                  </div>
                  {total === null ? (
                    <span className="text-[10.5px] text-slate-400">{p.liveError ? "—" : "…"}</span>
                  ) : (
                    <span
                      title={l ? `${l.inside} inside, ${l.ring} in watch ring` : undefined}
                      className={`flex min-w-[28px] items-center justify-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${
                        l!.inside > 0 ? "bg-red-100 text-red-700" : total > 0 ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Flame className="h-3 w-3" />{total}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[10.5px] leading-snug text-slate-400">Flame count = live fires inside or near each area.</p>
      </Section>

      <Section title="Base map" icon={MapIcon}>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Base map">
          {(Object.keys(BASEMAPS) as Basemap[]).map((b) => (
            <button
              key={b}
              role="radio"
              aria-checked={p.basemap === b}
              onClick={() => p.onBasemap(b)}
              className={`rounded-md py-1.5 text-[11.5px] font-semibold transition-colors ${
                p.basemap === b ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {tx(BASEMAPS[b].label)}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Layers" icon={Layers}>
        {(["Monitoring", "OpenStreetMap"] as const).map((group) => (
          <div key={group} className="mb-2 last:mb-0">
            <p className="mb-1 text-[10.5px] font-semibold text-slate-500">{tx(group)}</p>
            {LAYERS.filter((l) => l.group === group).map((l) => {
              const n = p.counts[l.key];
              return (
                <label key={l.key} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={p.layers[l.key]}
                    onChange={() => p.onToggle(l.key)}
                    className="h-3.5 w-3.5 accent-emerald-600"
                  />
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-300"
                    style={{ background: l.color }}
                  />
                  <span className="flex-1 text-[12px] text-slate-700">{tx(l.label)}</span>
                  {n !== undefined && <span className="text-[11px] tabular-nums text-slate-400">{n.toLocaleString("en-IN")}</span>}
                </label>
              );
            })}
          </div>
        ))}
      </Section>

      <div className="mt-auto px-4 py-3 text-[10.5px] leading-relaxed text-slate-400">
        Boundaries, villages, roads and water: OpenStreetMap. Fires: NASA FIRMS
        {p.history ? ` (archive ${p.history.first_date.slice(0, 4)}–${p.history.last_date.slice(0, 4)})` : ""}. Base maps: Esri.
      </div>
    </div>
  );
}
