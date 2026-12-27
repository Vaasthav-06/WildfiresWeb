"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { REGIONS, getRegion } from "@/lib/regions";
import { ZONE_COLORS, fmtIST, osmKind } from "@/lib/geofence";
import type { Alert } from "@/hooks/useAlerts";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import { escapeHtml } from "@/lib/escapeHtml";

export type OverlayKey = "outlines" | "tiger" | "water" | "roads" | "places" | "alerts";

export interface MapFeature { tag: string; name: string; detail?: string }

interface Props {
  activeRegion: string;
  visibleLayers: Record<OverlayKey, boolean>;
  alerts: Alert[];
  /** The point that was scored (reserve point or the visitor's click), marked with a ring. */
  scored: { lat: number; lon: number } | null;
  flyTo: { lat: number; lon: number } | null;
  onFeatureClick: (f: MapFeature) => void;
  onMapClick: (lat: number, lon: number) => void;
  onAlertClick: (alert: Alert) => void;
}

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const LABEL_ZOOM = 12; // names of places are always shown from this zoom on; before that on hover
const PLACE_COLOR = { village: "#A78BFA", office: "#60A5FA", place: "#F472B6" } as const;
const PLACE_TAG = { village: "Village", office: "Police / public office", place: "Named place" } as const;

/** Satellite map of one reserve with its outline, OpenStreetMap features and satellite fires. */
export default function GISPortalMap(props: Props) {
  const { activeRegion, visibleLayers, alerts, scored, flyTo } = props;
  const qf = useQueryFetch();
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groups = useRef<Partial<Record<OverlayKey, L.LayerGroup>>>({});
  const firstView = useRef(true);
  // Latest props, so map listeners never call an old handler.
  const cb = useRef(props);
  useEffect(() => { cb.current = props; });

  // Map (once).
  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, {
      zoomControl: false, minZoom: 5, maxZoom: 18, preferCanvas: false,
      maxBounds: L.latLngBounds([4, 62], [40, 102]), maxBoundsViscosity: 0.8,
    }).setView([24, 83], 6);
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomright", imperial: false, maxWidth: 110 }).addTo(map);
    L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { attribution: "Imagery © Esri, Maxar, Earthstar Geographics · Map data © OpenStreetMap contributors", maxZoom: 19 }).addTo(map);
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19 }).addTo(map);
    for (const [name, z] of [["tiger", 385], ["areas", 390], ["lines", 400], ["points", 610], ["fires", 620], ["scored", 630]] as const) {
      map.createPane(name).style.zIndex = String(z);
    }
    const labels = () => el.current?.classList.toggle("gis-labels", map.getZoom() >= LABEL_ZOOM);
    map.on("zoomend", labels);
    map.on("click", (e: L.LeafletMouseEvent) => cb.current.onMapClick(e.latlng.lat, e.latlng.lng));
    // The side panel opens and closes beside the map: keep the map the right size.
    const watch = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    watch.observe(el.current);
    mapRef.current = map;
    return () => {
      watch.disconnect();
      map.stop();
      Object.values(groups.current).forEach((g) => g?.remove());
      map.remove();
      mapRef.current = null; groups.current = {}; firstView.current = true;
    };
  }, []);

  /** Replace one layer group, honouring its switch. */
  const setGroup = (key: OverlayKey, group: L.LayerGroup) => {
    groups.current[key]?.remove();
    groups.current[key] = group;
    if (mapRef.current && cb.current.visibleLayers[key]) group.addTo(mapRef.current);
  };

  // Outlines of all reserves (the open one is stronger) and the tiger reserve area around the parks.
  useEffect(() => {
    let alive = true;
    Promise.all(REGIONS.map((r) => qf(`/gis/boundaries/${r.id}_boundary.geojson`))).then((files) => {
      if (!alive || !mapRef.current) return;
      const group = L.layerGroup();
      files.forEach((gj, i) => {
        const r = REGIONS[i];
        const c = ZONE_COLORS[r.official ? "national_park" : "study_area"];
        const active = r.id === activeRegion;
        const layer = L.geoJSON(gj, {
          pane: "areas",
          style: { color: c.line, weight: active ? 3 : 1.5, dashArray: r.official ? undefined : "8 6", fillColor: c.fill, fillOpacity: active ? 0.1 : 0.05 },
        });
        layer.bindTooltip(`<b>${escapeHtml(r.name)}</b><br>${escapeHtml(r.boundary_type)} · ${r.area_sq_km} km²`, { sticky: true, className: "gis-tip" });
        layer.on("click", () => cb.current.onFeatureClick({ tag: r.boundary_type, name: r.name, detail: `${r.state} · ${r.area_sq_km} km²` }));
        layer.addTo(group);
      });
      setGroup("outlines", group);
    }).catch(() => {});
    qf("/gis/geo_fence_zones.geojson").then((gj: GeoJSON.FeatureCollection) => {
      if (!alive || !mapRef.current) return;
      const group = L.layerGroup();
      for (const f of gj.features) {
        const p = f.properties as { region_id: string; zone_type: string; name: string; area_sqkm: number };
        if (p.region_id !== activeRegion || p.zone_type !== "buffer_zone") continue; // the park itself is an outline above
        const c = ZONE_COLORS.tiger_reserve;
        const layer = L.geoJSON(f, { pane: "tiger", style: { color: c.line, weight: 2, dashArray: "5 4", fillColor: c.fill, fillOpacity: 0.05 } });
        layer.bindTooltip(`<b>${escapeHtml(p.name)}</b><br>OpenStreetMap outline · ${p.area_sqkm} km²`, { sticky: true, className: "gis-tip" });
        layer.on("click", () => cb.current.onFeatureClick({ tag: "Tiger reserve", name: p.name, detail: `${p.area_sqkm} km²` }));
        layer.addTo(group);
      }
      setGroup("tiger", group);
    }).catch(() => {});
    return () => { alive = false; };
  }, [activeRegion, qf]);

  // OpenStreetMap water, roads and places of the open reserve.
  useEffect(() => {
    let alive = true;
    (["water", "roads", "places"] as const).forEach((k) => setGroup(k, L.layerGroup()));
    qf(`/gis/${activeRegion}_layers.geojson`).then((gj: GeoJSON.FeatureCollection) => {
      if (!alive || !mapRef.current) return; // another reserve was opened meanwhile
      const g = { water: L.layerGroup(), roads: L.layerGroup(), places: L.layerGroup() };
      for (const f of gj.features) {
        const p = (f.properties ?? {}) as { layer_type?: string; category?: string; name?: string };
        const kind = osmKind(p);
        const name = p.name ?? "";
        if (kind === "water" || kind === "road") {
          const area = f.geometry.type.endsWith("Polygon");
          const layer = L.geoJSON(f, {
            pane: "lines",
            style: kind === "water"
              ? { color: "#38BDF8", weight: area ? 1 : 2, fillColor: "#38BDF8", fillOpacity: area ? 0.35 : 0 }
              : { color: "#FDE68A", weight: 2, opacity: 0.9, fillOpacity: area ? 0.15 : 0 },
          });
          if (name) layer.bindTooltip(escapeHtml(name), { sticky: true, className: "gis-tip" });
          layer.on("click", () => cb.current.onFeatureClick({ tag: kind === "water" ? "River / lake" : "Road", name: name || "Unnamed" }));
          layer.addTo(kind === "water" ? g.water : g.roads);
        } else if (kind && f.geometry.type === "Point") {
          const [lon, lat] = f.geometry.coordinates;
          const m = L.circleMarker([lat, lon], { pane: "points", radius: 5, color: "#fff", weight: 1.5, fillColor: PLACE_COLOR[kind], fillOpacity: 1 });
          if (name) {
            m.bindTooltip(escapeHtml(name), { permanent: true, direction: "right", offset: [6, 0], className: "gis-label" });
            m.on("mouseover", () => m.getTooltip()?.getElement()?.classList.add("gis-label-hover"));
            m.on("mouseout", () => m.getTooltip()?.getElement()?.classList.remove("gis-label-hover"));
          }
          m.on("click", () => cb.current.onFeatureClick({ tag: PLACE_TAG[kind], name: name || "Unnamed", detail: p.category }));
          m.addTo(g.places);
        }
      }
      (["water", "roads", "places"] as const).forEach((k) => setGroup(k, g[k]));
    }).catch(() => {});
    return () => { alive = false; };
  }, [activeRegion, qf]);

  // Fires inside the reserves.
  useEffect(() => {
    if (!mapRef.current) return;
    const group = L.layerGroup();
    for (const a of alerts) {
      const m = L.circleMarker([a.lat, a.lon], { pane: "fires", radius: 8, color: "#fff", weight: 2, fillColor: "#DC2626", fillOpacity: 0.95 });
      m.bindTooltip(`<b>${escapeHtml(a.zone_name)}</b><br>${escapeHtml(fmtIST(a.detected_at))}`, { direction: "top", offset: [0, -8], className: "gis-tip" });
      m.on("click", (e) => { L.DomEvent.stopPropagation(e); cb.current.onAlertClick(a); });
      m.addTo(group);
    }
    setGroup("alerts", group);
  }, [alerts]);

  // Layer switches.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (Object.keys(visibleLayers) as OverlayKey[]).forEach((k) => {
      const g = groups.current[k];
      if (!g) return;
      if (visibleLayers[k]) g.addTo(map); else g.remove();
    });
  }, [visibleLayers]);

  // Ring around the scored point.
  useEffect(() => {
    if (!mapRef.current || !scored) return;
    const m = L.circleMarker([scored.lat, scored.lon], { pane: "scored", radius: 10, color: "#FB923C", weight: 3, fill: false, interactive: false }).addTo(mapRef.current);
    return () => { m.remove(); };
  }, [scored]);

  // Fit to the open reserve: jump on the first view, fly afterwards.
  useEffect(() => {
    const map = mapRef.current;
    const b = getRegion(activeRegion)?.bounds;
    if (!map || !b) return;
    const bounds = L.latLngBounds([b.lat_min, b.lon_min], [b.lat_max, b.lon_max]);
    const opts = { padding: [50, 50] as [number, number], maxZoom: 13 };
    if (firstView.current) map.fitBounds(bounds, { ...opts, animate: false });
    else map.flyToBounds(bounds, { ...opts, duration: 0.8 });
    firstView.current = false;
  }, [activeRegion]);

  useEffect(() => {
    if (mapRef.current && flyTo) mapRef.current.flyTo([flyTo.lat, flyTo.lon], 12, { duration: 0.8 });
  }, [flyTo]);

  // z-0 keeps the map's own layers below the page's panels.
  return <div ref={el} className="gis-map gis-dark absolute inset-0 z-0 bg-slate-900" aria-label="Map of the reserve" />;
}
