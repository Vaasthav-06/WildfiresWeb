"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  BASEMAPS, ZONE_COLORS, fmtCoord, osmKind,
  type Basemap, type Detection, type FenceRegion, type LayerKey, type OsmKind, type PastFire, type Selection, type ZoneProps,
} from "@/lib/geofence";
import { escapeHtml } from "@/lib/escapeHtml";

interface Props {
  fences: FenceRegion[];
  regionId: string;
  /** Bumped to fit the map to the region again (clicking the area that is already open). */
  fitKey: number;
  layers: Record<LayerKey, boolean>;
  basemap: Basemap;
  live: Detection[];
  past: PastFire[];
  osm: GeoJSON.FeatureCollection | undefined;
  selection: Selection | null;
  /** Bumped to fly the map to a point (from a list click). */
  focus: { lat: number; lon: number; n: number } | null;
  onSelect: (s: Selection | null) => void;
}

const LABEL_ZOOM = 12;
const FIRE_TOLERANCE = 4; // extra pixels around a fire dot that still count as the dot
const PAST_RADIUS = 3;
const liveRadius = (d: Detection) => 5 + Math.min(6, Math.sqrt(d.frp_mw ?? 0));
const OSM_POINT: Record<"village" | "office" | "place", string> = { village: "#7C3AED", office: "#2563EB", place: "#DB2777" };

function selPoint(s: Selection | null): [number, number] | null {
  if (!s) return null;
  if (s.kind === "fire") return [s.d.lat, s.d.lon];
  if (s.kind === "past") return [s.p[0], s.p[1]];
  if (s.kind === "osm" || s.kind === "point") return [s.lat, s.lon];
  return null;
}

export default function GisMap(props: Props) {
  const { fences, regionId, fitKey, layers, basemap, live, past, osm, selection, focus } = props;
  const el = useRef<HTMLDivElement>(null);
  const coordEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const fireRenderer = useRef<L.Canvas | null>(null);
  const base = useRef<L.TileLayer[]>([]);
  const groups = useRef<Partial<Record<LayerKey, L.LayerGroup>>>({});
  const highlight = useRef<L.CircleMarker | null>(null);
  const fitted = useRef(false);
  const cb = useRef(props);
  useEffect(() => { cb.current = props; });

  // Map (once).
  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, {
      // Borders, rings and OSM features are few, so they use SVG; only the (many) fire dots use a canvas.
      zoomControl: false, minZoom: 4, maxZoom: 19, preferCanvas: false, worldCopyJump: false,
      maxBounds: L.latLngBounds([0, 55], [42, 110]), maxBoundsViscosity: 0.8,
    }).setView([23.5, 82], 5);
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomleft", imperial: false, maxWidth: 140 }).addTo(map);
    for (const [name, z] of [["ring", 380], ["fences", 390], ["osmLines", 400], ["osmPoints", 610], ["fires", 620], ["sel", 630]] as const) {
      map.createPane(name).style.zIndex = String(z);
    }
    // One canvas covers the whole map, so it lets the mouse through; fireAt() finds the dot under the pointer instead.
    map.getPane("fires")!.style.pointerEvents = "none";
    fireRenderer.current = L.canvas({ pane: "fires", padding: 0.3 });
    const labels = () => el.current?.classList.toggle("gis-labels", map.getZoom() >= LABEL_ZOOM);
    map.on("zoomend", labels);
    labels();
    let raf = 0;
    map.on("mousemove", (e: L.LeafletMouseEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (coordEl.current) coordEl.current.textContent = fmtCoord(e.latlng.lat, e.latlng.lng); });
    });
    map.on("click", (e: L.LeafletMouseEvent) => cb.current.onSelect({ kind: "point", lat: e.latlng.lat, lon: e.latlng.lng }));

    // Fire dots: checked before the layers below them, so a dot wins over the park or village under it.
    const box = el.current;
    const onMap = (e: MouseEvent) => e.target === box || map.getPane("mapPane")!.contains(e.target as Node); // not the zoom buttons
    const fireAt = (e: MouseEvent): Selection | null => {
      const at = map.mouseEventToContainerPoint(e);
      const { live, past, layers, regionId } = cb.current;
      let best: Selection | null = null;
      let bestDist = Infinity;
      const near = (lat: number, lon: number, r: number) => {
        const dist = at.distanceTo(map.latLngToContainerPoint([lat, lon]));
        if (dist > r + FIRE_TOLERANCE || dist >= bestDist) return false;
        bestDist = dist;
        return true;
      };
      if (layers.live) for (const d of live) if (near(d.lat, d.lon, liveRadius(d))) best = { kind: "fire", d };
      if (!best && layers.past) for (const p of past) if (near(p[0], p[1], PAST_RADIUS)) best = { kind: "past", p, region: regionId };
      return best;
    };
    const tip = L.tooltip({ className: "gis-tip gis-fire-tip", direction: "top" });
    let hoverRaf = 0;
    const showFire = (s: Selection | null) => {
      box.classList.toggle("gis-on-fire", s !== null);
      if (s?.kind !== "fire") { tip.remove(); return; }
      const d = s.d;
      tip.options.offset = L.point(0, -liveRadius(d));
      tip.setContent(`<b>Fire ${escapeHtml(d.id)}</b><br>${d.status === "inside" ? "Inside fence" : `${escapeHtml(d.distance_km)} km outside`}`)
        .setLatLng([d.lat, d.lon]);
      if (!map.hasLayer(tip)) tip.addTo(map);
    };
    const onFireMove = (e: MouseEvent) => {
      cancelAnimationFrame(hoverRaf);
      hoverRaf = requestAnimationFrame(() => showFire(e.buttons === 0 && onMap(e) ? fireAt(e) : null));
    };
    const onFireLeave = () => { cancelAnimationFrame(hoverRaf); showFire(null); };
    const onFireClick = (e: MouseEvent) => {
      const dragged = (map.dragging as unknown as { moved: () => boolean }).moved();
      const s = !dragged && onMap(e) ? fireAt(e) : null;
      if (!s) return;
      e.stopPropagation();
      onFireLeave(); // the card replaces the small tooltip
      cb.current.onSelect(s);
    };
    box.addEventListener("mousemove", onFireMove);
    box.addEventListener("mouseleave", onFireLeave);
    box.addEventListener("click", onFireClick, true);

    mapRef.current = map;
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(hoverRaf);
      box.removeEventListener("mousemove", onFireMove);
      box.removeEventListener("mouseleave", onFireLeave);
      box.removeEventListener("click", onFireClick, true);
      // Remove vector layers while their canvas still exists; otherwise Leaflet schedules a redraw
      // on a destroyed canvas during map.remove() ("Cannot read properties of undefined (clearRect)").
      map.stop(); // end any fly-to animation first
      Object.values(groups.current).forEach((g) => g?.remove());
      highlight.current?.remove();
      map.remove();
      mapRef.current = null; groups.current = {}; base.current = []; highlight.current = null; fitted.current = false;
    };
  }, []);

  // Basemap.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    base.current.forEach((t) => t.remove());
    const b = BASEMAPS[basemap];
    base.current = b.layers.map((l, i) =>
      L.tileLayer(l.url, { zIndex: i + 1, maxZoom: 19, maxNativeZoom: 19, opacity: l.opacity ?? 1, attribution: i === 0 ? b.attribution : undefined, keepBuffer: 3 }).addTo(map),
    );
    el.current?.classList.toggle("gis-dark", b.dark);
  }, [basemap]);

  /** Replace one layer group, honouring its visibility switch. */
  const setGroup = (key: LayerKey, group: L.LayerGroup) => {
    const map = mapRef.current;
    groups.current[key]?.remove();
    groups.current[key] = group;
    if (map && cb.current.layers[key]) group.addTo(map);
  };

  // Fences and watch rings (all regions; the active one is stronger).
  useEffect(() => {
    if (!mapRef.current || !fences.length) return;
    const zoneGroup = L.layerGroup();
    const ringGroup = L.layerGroup();
    for (const r of fences) {
      const active = r.id === regionId;
      L.geoJSON(r.ring as GeoJSON.Feature, {
        pane: "ring", interactive: false,
        style: { color: "#F59E0B", weight: active ? 1.5 : 1, dashArray: "4 5", fillColor: "#F59E0B", fillOpacity: active ? 0.07 : 0.03 },
      }).addTo(ringGroup);
      L.geoJSON(r.zones as GeoJSON.FeatureCollection, {
        pane: "fences",
        style: (f) => {
          const k = (f!.properties as ZoneProps).kind;
          const c = ZONE_COLORS[k];
          return { color: c.line, weight: active ? 2.5 : 1.5, dashArray: k === "study_area" ? "8 6" : undefined,
            fillColor: c.fill, fillOpacity: active ? (k === "tiger_reserve" ? 0.05 : 0.1) : 0.04 };
        },
        onEachFeature: (f, layer) => {
          const p = f.properties as ZoneProps;
          layer.bindTooltip(`<b>${escapeHtml(p.name)}</b><br>${escapeHtml(p.kind_label)} · ${p.area_km2.toLocaleString("en-IN")} km²`, { sticky: true, className: "gis-tip" });
          layer.on("click", (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e);
            cb.current.onSelect({ kind: "zone", z: p, lat: e.latlng.lat, lon: e.latlng.lng });
          });
        },
      }).addTo(zoneGroup);
    }
    setGroup("fences", zoneGroup);
    setGroup("ring", ringGroup);
     
  }, [fences, regionId]);

  // Fit to the region.
  useEffect(() => {
    const r = fences.find((f) => f.id === regionId);
    if (!mapRef.current || !r) return;
    const [w, s, e, n] = r.bbox;
    const b: L.LatLngBoundsExpression = [[s, w], [n, e]];
    // First view: jump straight there (no fly-in from all of India, no half-loaded zoom levels).
    if (!fitted.current) mapRef.current.fitBounds(b, { padding: [24, 24], maxZoom: 13, animate: false });
    else mapRef.current.flyToBounds(b, { padding: [24, 24], duration: 0.8, maxZoom: 13 });
    fitted.current = true;
  }, [fences, regionId, fitKey]);

  // OpenStreetMap layers for the region.
  useEffect(() => {
    if (!mapRef.current) return;
    const g: Record<OsmKind, L.LayerGroup> = {
      village: L.layerGroup(), office: L.layerGroup(), place: L.layerGroup(), road: L.layerGroup(), water: L.layerGroup(),
    };
    for (const f of osm?.features ?? []) {
      const p = (f.properties ?? {}) as { layer_type?: string; category?: string; name?: string };
      const kind = osmKind(p);
      if (!kind) continue;
      const name = p.name ?? "";
      if (kind === "road" || kind === "water") {
        const isArea = f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon";
        const layer = L.geoJSON(f, {
          pane: "osmLines",
          style: kind === "road"
            ? { color: "#FDE68A", weight: 2, opacity: 0.9, fillOpacity: isArea ? 0.15 : 0 }
            : { color: "#38BDF8", weight: isArea ? 1 : 2, opacity: 0.95, fillColor: "#38BDF8", fillOpacity: isArea ? 0.35 : 0 },
        });
        if (name) layer.bindTooltip(escapeHtml(name), { sticky: true, className: "gis-tip" });
        layer.on("click", (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          cb.current.onSelect({ kind: "osm", osm: kind, name, category: p.category, lat: e.latlng.lat, lon: e.latlng.lng });
        });
        layer.addTo(g[kind]);
      } else if (f.geometry.type === "Point") {
        const [lon, lat] = f.geometry.coordinates as [number, number];
        const m = L.circleMarker([lat, lon], { pane: "osmPoints", radius: kind === "village" ? 5 : 4.5, color: "#fff", weight: 1.5, fillColor: OSM_POINT[kind], fillOpacity: 1 });
        if (name) {
          m.bindTooltip(escapeHtml(name), { permanent: true, direction: "right", offset: [6, 0], className: "gis-label" });
          m.on("mouseover", () => m.getTooltip()?.getElement()?.classList.add("gis-label-hover"));
          m.on("mouseout", () => m.getTooltip()?.getElement()?.classList.remove("gis-label-hover"));
        }
        m.on("click", (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          cb.current.onSelect({ kind: "osm", osm: kind, name, category: p.category, lat, lon });
        });
        m.addTo(g[kind]);
      }
    }
    (Object.keys(g) as OsmKind[]).forEach((k) => setGroup(k, g[k]));
     
  }, [osm]);

  // Past fires (archive) for the region.
  useEffect(() => {
    if (!mapRef.current) return;
    const group = L.layerGroup();
    const renderer = fireRenderer.current!;
    for (const p of past) {
      L.circleMarker([p[0], p[1]], {
        renderer, interactive: false, radius: PAST_RADIUS, stroke: false, fillColor: p[6] === "i" ? "#FB923C" : "#FCD34D", fillOpacity: 0.75,
      }).addTo(group);
    }
    setGroup("past", group);
     
  }, [past]);

  // Live fires (all regions).
  useEffect(() => {
    if (!mapRef.current) return;
    const group = L.layerGroup();
    const renderer = fireRenderer.current!;
    for (const d of live) {
      L.circleMarker([d.lat, d.lon], {
        renderer, interactive: false, radius: liveRadius(d), color: "#fff", weight: 1.5, fillColor: d.status === "inside" ? "#DC2626" : "#F59E0B", fillOpacity: 0.95,
      }).addTo(group);
    }
    setGroup("live", group);
     
  }, [live]);

  // Layer switches.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (Object.keys(layers) as LayerKey[]).forEach((k) => {
      const g = groups.current[k];
      if (!g) return;
      if (layers[k] && !map.hasLayer(g)) g.addTo(map);
      if (!layers[k] && map.hasLayer(g)) g.remove();
    });
  }, [layers]);

  // Selected point marker.
  useEffect(() => {
    const map = mapRef.current;
    highlight.current?.remove();
    highlight.current = null;
    const at = selPoint(selection);
    if (!map || !at) return;
    highlight.current = L.circleMarker(at, { pane: "sel", radius: 13, color: "#fff", weight: 3, fill: false, interactive: false, className: "gis-sel" }).addTo(map);
  }, [selection]);

  useEffect(() => {
    if (!mapRef.current || !focus) return;
    mapRef.current.flyTo([focus.lat, focus.lon], Math.max(mapRef.current.getZoom(), 13), { duration: 0.7 });
  }, [focus]);

  return (
    <div className="absolute inset-0">
      <div ref={el} className="gis-map h-full w-full bg-slate-900" />
      <div
        ref={coordEl}
        aria-hidden
        className="pointer-events-none absolute bottom-[34px] left-2.5 z-[700] rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10.5px] text-white/90 max-md:hidden"
      />
    </div>
  );
}
