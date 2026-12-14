"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAppStore } from "@/stores/appStore";
import { INDIA_CENTER, INDIA_ZOOM, api } from "@/lib/constants";
import { HEATMAP_BOUNDS, cellKey, riskBand } from "@/lib/risk";
import ActiveFireLayer from "@/components/map/ActiveFireLayer";
import RegionOverlay from "@/components/map/RegionOverlay";
import AlertMarkerLayer from "@/components/map/AlertMarkerLayer";
import { useHeatmapSummary } from "@/hooks/useHeatmap";

const IMG_URL = api("/api/v1/heatmap-image.png");
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
const ESRI_ATTR = "Map © Esri, HERE, Garmin, OpenStreetMap contributors";
const HEATMAP_OPACITY = 0.6;

interface Hover { x: number; y: number; lat: number; lon: number; risk: number }

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const overlayRef = useRef<L.ImageOverlay | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  const heatmapVisible = useAppStore((s) => s.heatmapVisible);
  const firmsVisible = useAppStore((s) => s.firmsVisible);
  const alertsVisible = useAppStore((s) => s.alertsVisible);
  const reserve = useAppStore((s) => s.activeReserve);
  const selectedPoint = useAppStore((s) => s.selectedPoint);
  const flyTo = useAppStore((s) => s.flyTo);
  const setFlyTo = useAppStore((s) => s.setFlyTo);
  const { data: heatmap, byCell } = useHeatmapSummary();
  const version = heatmap?.source === "model" ? heatmap.generated_at : undefined;

  // Map and base layers, created once.
  useEffect(() => {
    if (!container.current) return;
    const m = L.map(container.current, {
      center: [INDIA_CENTER[1], INDIA_CENTER[0]],
      zoom: INDIA_ZOOM,
      minZoom: 4, maxZoom: 16,
      zoomSnap: 0.25,
      zoomControl: false, attributionControl: false,
      preferCanvas: false,
      maxBounds: L.latLngBounds([0.0, 60.0], [42.0, 104.0]),
      maxBoundsViscosity: 1.0,
    });
    L.control.zoom({ position: "topleft" }).addTo(m);
    L.control.attribution({ position: "bottomright", prefix: false }).addTo(m);
    L.tileLayer(`${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { attribution: ESRI_ATTR, maxNativeZoom: 16 }).addTo(m);
    // Place names go in a pane above the heatmap so they stay readable.
    m.createPane("labels").style.zIndex = "450";
    m.getPane("labels")!.style.pointerEvents = "none";
    L.tileLayer(`${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { pane: "labels", maxNativeZoom: 16 }).addTo(m);

    m.on("click", (e: L.LeafletMouseEvent) => {
      if (useAppStore.getState().predictionMode) useAppStore.getState().setSelectedPoint({ lat: e.latlng.lat, lon: e.latlng.lng });
    });
    setMap(m);
    return () => { m.stop(); m.remove(); setMap(null); overlayRef.current = null; markerRef.current = null; };
  }, []);

  // Heatmap image: added once a real heatmap exists, reloaded when the backend builds a new one.
  useEffect(() => {
    if (!map || !version) return;
    // `f` names the image layout (grid cells in Web Mercator) so browsers drop images cached before it.
    const url = `${IMG_URL}?f=cells-merc&v=${encodeURIComponent(version)}`;
    if (overlayRef.current) { overlayRef.current.setUrl(url); return; }
    const opacity = useAppStore.getState().heatmapVisible ? HEATMAP_OPACITY : 0;
    overlayRef.current = L.imageOverlay(url, HEATMAP_BOUNDS, { opacity, zIndex: 300, className: "heatmap-img" }).addTo(map);
  }, [map, version]);

  useEffect(() => {
    overlayRef.current?.setOpacity(heatmapVisible ? HEATMAP_OPACITY : 0);
  }, [heatmapVisible]);

  // Hover read-out: the exact model score of the grid cell under the mouse.
  useEffect(() => {
    if (!map) return;
    let frame = 0;
    const onMove = (e: L.LeafletMouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const p = useAppStore.getState().heatmapVisible ? byCell.get(cellKey(e.latlng.lat, e.latlng.lng)) : undefined;
        setHover(p ? { x: e.containerPoint.x, y: e.containerPoint.y, ...p } : null);
      });
    };
    const onOut = () => { cancelAnimationFrame(frame); setHover(null); };
    map.on("mousemove", onMove);
    map.on("mouseout", onOut);
    return () => { cancelAnimationFrame(frame); map.off("mousemove", onMove); map.off("mouseout", onOut); };
  }, [map, byCell]);

  // Zoom to the chosen reserve's real outline, or back to all of India.
  const firstView = useRef(true);
  useEffect(() => {
    if (!map) return;
    if (firstView.current) { firstView.current = false; if (!reserve) return; }
    if (reserve) map.flyToBounds(L.latLngBounds(reserve.bounds), { padding: [60, 60], duration: 1.0, maxZoom: 12 });
    else map.flyTo([INDIA_CENTER[1], INDIA_CENTER[0]], INDIA_ZOOM, { duration: 0.8 });
  }, [map, reserve]);

  useEffect(() => {
    if (!map || !flyTo) return;
    map.flyTo([flyTo.lat, flyTo.lon], flyTo.zoom, { duration: 1.0 });
    setFlyTo(null);
  }, [map, flyTo, setFlyTo]);

  useEffect(() => {
    if (!map) return;
    if (markerRef.current) { map.removeLayer(markerRef.current); markerRef.current = null; }
    if (!selectedPoint) return;
    markerRef.current = L.circleMarker([selectedPoint.lat, selectedPoint.lon], {
      radius: 8, color: "#F97316", fillColor: "#F97316", fillOpacity: 0.5, weight: 2.5,
    }).addTo(map);
  }, [map, selectedPoint]);

  const band = hover ? riskBand(hover.risk) : null;

  return (
    <>
      <div ref={container} className="absolute inset-0 z-0 bg-[#1f1f1f]" />
      <ActiveFireLayer map={map} visible={firmsVisible} />
      <RegionOverlay map={map} reserveId={reserve?.id ?? null} />
      <AlertMarkerLayer map={map} visible={alertsVisible} />
      {hover && band && (
        <div
          className="pointer-events-none absolute z-[35] rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-[11px] text-white shadow-lg ring-1 ring-white/10"
          style={{ left: hover.x + 14, top: hover.y + 14 }}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: band.color }} />
            {band.label} · {hover.risk.toFixed(1)}%
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-300">
            cell {hover.lat.toFixed(1)}°N, {hover.lon.toFixed(1)}°E
          </div>
        </div>
      )}
    </>
  );
}
