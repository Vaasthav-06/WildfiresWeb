"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useImageBounds } from "@/hooks/useEncroachment";
import type { Overlay, Patch, Region } from "@/lib/encroachment";
import { escapeHtml } from "@/lib/escapeHtml";

interface Props {
  region: Region | null;
  before: number | null;
  after: number | null;
  overlay: Overlay;
  opacity: number;
  /** Before/after swipe: divider position 0-1, or null when off. */
  swipe: number | null;
  analysed: boolean;
  tileVersion: string;
  analysisVersion: string;
  patches: Patch[];
  showPatches: boolean;
  selectedId: string | null;
  focus: { id: string; n: number } | null;
  point: { lat: number; lon: number } | null;
  onPatchClick: (id: string) => void;
  onMapClick: (lat: number, lon: number) => void;
}

const BASE = "https://server.arcgisonline.com/ArcGIS/rest/services";

// Scale bar beside the zoom buttons (they stay free of the layer panel) and a readable map credit.
const MAP_CLASS = "absolute inset-0 z-0 cursor-crosshair bg-slate-900 [&_.leaflet-control-scale]:absolute [&_.leaflet-control-scale]:bottom-5 [&_.leaflet-control-scale]:right-12 " +
  "[&_.leaflet-control-attribution]:bg-white/75! [&_.leaflet-control-attribution]:opacity-90!";

/** Saved map image of a layer; `v` makes browsers fetch new ones when the analysis changes. */
function imageUrl(region: string, before: number, after: number, overlay: Overlay, v: string,
  side?: "before" | "after"): string | null {
  const p = `/landcover/${region}/img`;
  switch (overlay.kind) {
    case "index": {
      const year = (side ?? overlay.year) === "before" ? before : after;
      return `${p}/index-${year}-${overlay.index}.png?v=${v}`;
    }
    case "delta":
      return `${p}/delta-${before}-${after}-${overlay.index}.png?v=${v}`;
    case "landcover":
      return `${p}/class-${before}-${after}-${side ?? overlay.year}.png?v=${v}`;
    case "change":
      return `${p}/class-${before}-${after}-change.png?v=${v}`;
    default:
      return null;
  }
}

export default function ChangeMap(props: Props) {
  const { region, before, after, overlay, opacity, swipe, analysed, tileVersion, analysisVersion, patches, showPatches, selectedId, focus, point } = props;
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const boundary = useRef<L.GeoJSON | null>(null);
  const tiles = useRef<L.ImageOverlay[]>([]);
  const patchLayer = useRef<L.GeoJSON | null>(null);
  const byId = useRef(new Map<string, L.Path>());
  const marker = useRef<L.CircleMarker | null>(null);
  const cb = useRef(props);
  useEffect(() => { cb.current = props; });

  // Map, basemap and panes (once).
  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, { zoomControl: false, minZoom: 5, maxZoom: 17, preferCanvas: true }).setView([23, 82], 5);
    map.attributionControl.setPrefix(false);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
    L.tileLayer(`${BASE}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
      maxZoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics · Analysis: Sentinel-2 (ESA Copernicus)",
    }).addTo(map);
    for (const [name, z] of [["overlayBefore", 300], ["overlayAfter", 301], ["labels", 640]] as const) {
      const pane = map.createPane(name);
      pane.style.zIndex = String(z);
      pane.style.pointerEvents = "none";
    }
    L.tileLayer(`${BASE}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { pane: "labels", maxZoom: 19, opacity: 0.8 }).addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => cb.current.onMapClick(e.latlng.lat, e.latlng.lng));
    mapRef.current = map;
    const ids = byId.current;
    return () => { map.remove(); mapRef.current = null; ids.clear(); };
  }, []);

  // Reserve boundary; fit to it when the region changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !region) return;
    boundary.current?.remove();
    boundary.current = null;
    const [w, s, e, n] = region.bbox;
    map.fitBounds([[s, w], [n, e]], { paddingTopLeft: [map.getSize().x > 900 ? 380 : 20, 90], paddingBottomRight: [map.getSize().x > 900 ? 300 : 20, 30] });
    let alive = true;
    fetch(`/gis/boundaries/${region.id}_boundary.geojson`)
      .then((r) => (r.ok ? r.json() : null))
      .then((gj) => {
        if (!alive || !gj || mapRef.current !== map) return;
        boundary.current = L.geoJSON(gj, {
          interactive: false,
          style: { color: "#FFFFFF", weight: 2.5, opacity: 0.95, fill: false, dashArray: region.official_boundary ? undefined : "8 6" },
        }).addTo(map);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [region]);

  // Overlay tiles (one layer, or two for the before/after swipe).
  const imageBounds = useImageBounds(region?.id ?? null).data;
  const swipeOn = swipe !== null;
  useEffect(() => {
    const map = mapRef.current;
    tiles.current.forEach((t) => t.remove());
    tiles.current = [];
    if (!map || !region || before === null || after === null) return;
    const needsAnalysis = overlay.kind === "landcover" || overlay.kind === "change";
    if (needsAnalysis && !analysed) return;
    const canSwipe = swipeOn && (overlay.kind === "index" || overlay.kind === "landcover");
    const sides: ("before" | "after" | undefined)[] = canSwipe ? ["before", "after"] : [undefined];
    tiles.current = sides.flatMap((side) => {
      const url = imageUrl(region.id, before, after, overlay, `${tileVersion}.${analysisVersion}`, side);
      if (!url || !imageBounds) return [];
      return [L.imageOverlay(url, imageBounds, {
        pane: side === "before" ? "overlayBefore" : "overlayAfter", opacity, className: "heatmap-img",
      }).addTo(map)];
    });
    // opacity is applied by its own effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, before, after, overlay, analysed, swipeOn, tileVersion, analysisVersion, imageBounds]);

  useEffect(() => { tiles.current.forEach((t) => t.setOpacity(opacity)); }, [opacity]);

  // Swipe: clip the two overlay panes at the divider.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pb = map.getPane("overlayBefore")!, pa = map.getPane("overlayAfter")!;
    const clear = () => { pb.style.clip = ""; pa.style.clip = ""; };
    if (swipe === null) { clear(); return; }
    const update = () => {
      const nw = map.containerPointToLayerPoint([0, 0]);
      const se = map.containerPointToLayerPoint(map.getSize());
      const x = nw.x + map.getSize().x * swipe;
      pb.style.clip = `rect(${nw.y}px, ${x}px, ${se.y}px, ${nw.x}px)`;
      pa.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${x}px)`;
    };
    update();
    map.on("move zoom resize", update);
    return () => { map.off("move zoom resize", update); clear(); };
  }, [swipe]);

  // With the patches switched off, the one picked from the list is still drawn.
  const drawn = useMemo(
    () => (showPatches ? patches : patches.filter((f) => f.properties.id === selectedId)),
    [patches, showPatches, selectedId],
  );

  // Change patches (canvas renderer: fast with thousands of polygons).
  useEffect(() => {
    const map = mapRef.current;
    patchLayer.current?.remove();
    patchLayer.current = null;
    byId.current.clear();
    if (!map || !drawn.length) return;
    // The map uses preferCanvas, so these polygons are drawn on one canvas.
    const layer = L.geoJSON({ type: "FeatureCollection", features: drawn } as GeoJSON.FeatureCollection, {
      style: (f) => {
        const p = (f as unknown as Patch).properties;
        return { color: p.color, weight: 1.5, fillColor: p.color, fillOpacity: 0.35 };
      },
      onEachFeature: (f, l) => {
        const p = (f as unknown as Patch).properties;
        byId.current.set(p.id, l as L.Path);
        l.bindTooltip(`<b>${escapeHtml(p.label)}</b><br/>${p.area_ha.toFixed(2)} ha${p.confidence ? ` · ${escapeHtml(p.confidence)} confidence` : ""}`, { sticky: true, direction: "top" });
        l.on("click", (e: L.LeafletMouseEvent) => { L.DomEvent.stop(e); cb.current.onPatchClick(p.id); });
      },
    }).addTo(map);
    patchLayer.current = layer;
  }, [drawn]);

  // Highlight the selected patch.
  useEffect(() => {
    byId.current.forEach((l, id) => {
      const sel = id === selectedId;
      l.setStyle({ weight: sel ? 4 : 1.5, fillOpacity: sel ? 0.55 : 0.35, color: sel ? "#FFFFFF" : (l.options.fillColor as string) });
      if (sel) l.bringToFront();
    });
  }, [selectedId, drawn]);

  // Zoom to a patch picked from the list.
  useEffect(() => {
    const map = mapRef.current;
    const l = focus && (byId.current.get(focus.id) as unknown as L.Polygon | undefined);
    if (!map || !l) return;
    // On wide screens keep the patch clear of the side panels and the patch card at the bottom.
    const wide = map.getSize().x >= 1024;
    map.flyToBounds(l.getBounds(), {
      maxZoom: 16, duration: 0.7,
      ...(wide ? { paddingTopLeft: [390, 90], paddingBottomRight: [300, 370] } : { padding: [60, 60] }),
    });
  }, [focus]);

  // Marker for the inspected point.
  useEffect(() => {
    const map = mapRef.current;
    marker.current?.remove();
    marker.current = map && point
      ? L.circleMarker([point.lat, point.lon], { radius: 7, color: "#FFFFFF", weight: 2.5, fillColor: "#0EA5E9", fillOpacity: 1, interactive: false }).addTo(map)
      : null;
  }, [point]);

  return <div ref={el} className={MAP_CLASS} aria-label="Map of forest change" />;
}
