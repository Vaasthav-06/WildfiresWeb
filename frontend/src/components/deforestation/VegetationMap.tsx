"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { TREND_STYLE, type Bounds, type Zone } from "@/lib/deforestation";

interface Props {
  zones: Zone[];
  selectedId: number | null;
  area: Bounds | null;
  drawMode: boolean;
  onZoneClick: (id: number) => void;
  onAreaDrawn: (b: Bounds) => void;
  onDrawCancel: () => void;
}

const INDIA = L.latLngBounds([6.0, 68.0], [37.6, 97.5]);
const AREA_STYLE: L.PathOptions = { color: "#2563EB", weight: 2, fillColor: "#3B82F6", fillOpacity: 0.12, dashArray: "6 4" };

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Leaflet map: satellite imagery, reserve outlines coloured by trend, and rectangle drawing. */
export default function VegetationMap({ zones, selectedId, area, drawMode, onZoneClick, onAreaDrawn, onDrawCancel }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const zoneLayers = useRef(new Map<number, L.GeoJSON>());
  const areaLayer = useRef<L.Rectangle | null>(null);
  const lastDrawEnd = useRef(0);
  // Latest callbacks, so map listeners never hold stale ones.
  const cb = useRef({ onZoneClick, onAreaDrawn, onDrawCancel, drawMode });
  useEffect(() => { cb.current = { onZoneClick, onAreaDrawn, onDrawCancel, drawMode }; });

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, {
      minZoom: 4, maxZoom: 17, zoomControl: false, attributionControl: true,
      maxBounds: INDIA.pad(0.15), maxBoundsViscosity: 1.0, preferCanvas: false,
    }).fitBounds(INDIA);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics", maxZoom: 19,
    }).addTo(map);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Labels © Esri", maxZoom: 19, opacity: 0.85,
    }).addTo(map);
    mapRef.current = map;
    const layers = zoneLayers.current;
    return () => { map.remove(); mapRef.current = null; layers.clear(); areaLayer.current = null; };
  }, []);

  // Reserve outlines (rebuilt only when the zone list changes).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layers = zoneLayers.current;
    layers.forEach((l) => l.remove());
    layers.clear();
    zones.forEach((z) => {
      const st = TREND_STYLE[z.summary.trend];
      const layer = L.geoJSON(z.geometry as GeoJSON.GeoJsonObject, {
        style: { color: st.color, weight: 2.5, fillColor: st.color, fillOpacity: 0.15 },
      });
      layer.bindTooltip(
        `<div style="font:12px/1.45 Inter,system-ui"><b>${escapeHtml(z.name)}</b><br/>` +
        `<span style="color:${st.color};font-weight:600">${st.label}</span> · NDVI ${z.summary.first_ndvi.toFixed(3)} → ${z.summary.last_ndvi.toFixed(3)}</div>`,
        { direction: "top", sticky: true },
      );
      // Ignored while drawing, and for the click that ends a drawn rectangle.
      layer.on("click", () => {
        if (!cb.current.drawMode && performance.now() - lastDrawEnd.current > 400) cb.current.onZoneClick(z.id);
      });
      layer.addTo(map);
      layers.set(z.id, layer);
    });
    if (zones.length) {
      const all = L.latLngBounds([]);
      layers.forEach((l) => all.extend(l.getBounds()));
      // Keep every reserve clear of the top bar and the left card.
      const wide = map.getSize().x >= 640;
      if (all.isValid()) map.fitBounds(all, { paddingTopLeft: [wide ? 320 : 30, 110], paddingBottomRight: [50, 40] });
    }
  }, [zones]);

  // Highlight and zoom to the selected reserve.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    zoneLayers.current.forEach((layer, id) => {
      const sel = id === selectedId;
      layer.setStyle({ weight: sel ? 4 : 2.5, fillOpacity: sel ? 0.28 : 0.15 });
      if (sel) {
        layer.bringToFront();
        // Leave room for the detail panel on the right on wide screens.
        const w = map.getSize().x;
        const left = w > 900 ? 320 : 40;
        const right = w >= 640 ? 470 : 40;
        map.flyToBounds(layer.getBounds(), { paddingTopLeft: [left, 100], paddingBottomRight: [right, 40], duration: 0.8, maxZoom: 11 });
      }
    });
  }, [selectedId]);

  // Drawn rectangle shown on the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    areaLayer.current?.remove();
    areaLayer.current = area ? L.rectangle([[area.south, area.west], [area.north, area.east]], AREA_STYLE).addTo(map) : null;
    if (areaLayer.current) {
      // Keep the drawn area in view beside the detail panel, without zooming in.
      const w = map.getSize().x;
      map.flyToBounds(areaLayer.current.getBounds(), {
        paddingTopLeft: [w > 900 ? 320 : 40, 100], paddingBottomRight: [w >= 640 ? 470 : 40, 40],
        maxZoom: map.getZoom(), duration: 0.6,
      });
    }
  }, [area]);

  // Rectangle drawing with pointer events (mouse, pen and touch).
  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el || !drawMode) return;
    map.dragging.disable();
    map.boxZoom.disable();
    map.doubleClickZoom.disable();
    el.style.cursor = "crosshair";
    el.style.touchAction = "none";
    let start: L.LatLng | null = null;
    let preview: L.Rectangle | null = null;
    const toLatLng = (e: PointerEvent) => map.mouseEventToLatLng(e as unknown as MouseEvent);

    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest(".leaflet-control")) return;
      start = toLatLng(e);
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!start) return;
      const b = L.latLngBounds(start, toLatLng(e));
      if (preview) preview.setBounds(b);
      else preview = L.rectangle(b, { ...AREA_STYLE, fillOpacity: 0.08 }).addTo(map);
    };
    const up = (e: PointerEvent) => {
      if (!start) return;
      const a = map.latLngToContainerPoint(start);
      const end = toLatLng(e);
      const bPx = map.latLngToContainerPoint(end);
      preview?.remove();
      preview = null;
      const s = start;
      start = null;
      if (a.distanceTo(bPx) < 8) return; // a click, not a drag: stay in draw mode
      lastDrawEnd.current = performance.now();
      const b = L.latLngBounds(s, end);
      cb.current.onAreaDrawn({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") cb.current.onDrawCancel(); };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
      preview?.remove();
      map.dragging.enable();
      map.boxZoom.enable();
      map.doubleClickZoom.enable();
      el.style.cursor = "";
      el.style.touchAction = "";
    };
  }, [drawMode]);

  return <div ref={containerRef} className="absolute inset-0 z-0 bg-slate-800" aria-label="Map of monitored forest areas" />;
}
