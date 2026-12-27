"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useLang } from "@/components/auth/LanguageProvider";
import { CONF_LABEL, fmtCoord, fmtIST, googleMapsUrl, timeAgo, type Selection } from "@/lib/geofence";

const OSM_LABEL = { village: "Village", office: "Police / public office", place: "Named place", road: "Road", water: "River / lake" };

const IST = { timeZone: "Asia/Kolkata" } as const;

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-[11.5px]">
      <span className="text-slate-500">{k}</span>
      <span className="text-right font-medium text-slate-800">{v}</span>
    </div>
  );
}

function describe(s: Selection): { tag: string; tone: string; title: string; lat: number; lon: number; rows: [string, React.ReactNode][]; source: string } {
  switch (s.kind) {
    case "fire": {
      const d = s.d;
      return {
        tag: d.status === "inside" ? "Live fire · inside fence" : "Live fire · watch ring",
        tone: d.status === "inside" ? "text-red-600" : "text-amber-600",
        title: `Fire ${d.id}`, lat: d.lat, lon: d.lon,
        rows: [
          ["Seen", `${fmtIST(d.time_utc)} (${timeAgo(d.time_utc)})`],
          ["Where", d.status === "inside" ? "Inside the fence" : `${d.distance_km} km outside the fence`],
          ["Confidence", d.confidence],
          ["Fire power", d.frp_mw != null ? `${d.frp_mw.toFixed(1)} MW` : "not reported"],
          ["Satellite", `${d.instrument} · ${d.satellite} · ${d.daynight} pass`],
          ["Pixel size", `${d.pixel_km} km²`],
        ],
        source: "NASA FIRMS near-real-time",
      };
    }
    case "past": {
      const [lat, lon, date, hhmm, c, frp, st] = s.p;
      const t = String(hhmm).padStart(4, "0");
      const seen = new Date(`${date}T${t.slice(0, 2)}:${t.slice(2)}:00Z`); // the archive stores UTC
      return {
        tag: "Past fire", tone: "text-orange-600", title: seen.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric" }), lat, lon,
        rows: [
          ["Time", `${seen.toLocaleTimeString("en-IN", { ...IST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} IST`],
          ["Where", st === "i" ? "Inside the fence" : "In the watch ring"],
          ["Confidence", CONF_LABEL[c] ?? c],
          ["Fire power", `${frp.toFixed(1)} MW`],
        ],
        source: "NASA FIRMS VIIRS archive",
      };
    }
    case "zone":
      return {
        tag: s.z.kind_label, tone: "text-emerald-700", title: s.z.name, lat: s.lat, lon: s.lon,
        rows: [
          ["Area", `${s.z.area_km2.toLocaleString("en-IN")} km²`],
          ["Border length", `${s.z.perimeter_km.toLocaleString("en-IN")} km`],
          ["Boundary", s.z.official ? "OpenStreetMap outline" : "Approximate study area"],
        ],
        source: s.z.source,
      };
    case "osm":
      return {
        tag: OSM_LABEL[s.osm], tone: "text-violet-700", title: s.name || "Unnamed", lat: s.lat, lon: s.lon,
        rows: s.category ? [["Type", s.category]] : [],
        source: "OpenStreetMap",
      };
    case "point":
      return { tag: "Map point", tone: "text-slate-500", title: "Selected location", lat: s.lat, lon: s.lon, rows: [], source: "" };
  }
}

export default function FeatureCard({ selection, onClose }: { selection: Selection; onClose: () => void }) {
  const { tx } = useLang();
  const [copied, setCopied] = useState(false);
  const d = describe(selection);
  const coords = `${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}`;
  return (
    <div className="w-[min(380px,calc(100vw-24px))] rounded-xl bg-white p-3.5 shadow-2xl ring-1 ring-slate-200">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className={`text-[10.5px] font-bold uppercase tracking-wider ${d.tone}`}>{d.tag}</p>
          <p className="truncate text-[14px] font-bold text-slate-900">{d.title}</p>
          <p className="font-mono text-[11px] text-slate-500">{fmtCoord(d.lat, d.lon)}</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <X className="h-4 w-4" />
        </button>
      </div>
      {d.rows.length > 0 && <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2.5">{d.rows.map(([k, v]) => <Row key={k} k={k} v={v} />)}</div>}
      <div className="mt-3 flex items-center gap-2">
        <a
          href={googleMapsUrl(d.lat, d.lon)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-1.5 text-[12px] font-semibold text-white hover:bg-slate-700"
        >
          {tx("Open in Google Maps")} <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <button
          onClick={() => navigator.clipboard?.writeText(coords).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
          className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {tx(copied ? "Copied" : "Copy")}
        </button>
      </div>
      {d.source && <p className="mt-2 text-[10px] text-slate-400">Source: {d.source}</p>}
    </div>
  );
}
