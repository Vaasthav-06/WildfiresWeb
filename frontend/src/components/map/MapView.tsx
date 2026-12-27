"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useQuery } from "@tanstack/react-query";
import { useAppStore } from "@/stores/appStore";
import { INDIA_CENTER, INDIA_VIEW, INDIA_ZOOM } from "@/lib/constants";
import { HEATMAP_BOUNDS, HEATMAP_CELL_DEG, cellKey } from "@/lib/risk";
import { fetchJson } from "@/lib/fetchJson";
import { INDIA_OUTLINE_URL, allRings, type OutlineGeoJSON } from "@/lib/indiaOutline";
import { buildRiskField } from "@/lib/riskField";
import { createRiskLayer, type RiskLayer } from "@/components/map/riskLayer";
import RiskCellCard from "@/components/map/RiskCellCard";
import ActiveFireLayer from "@/components/map/ActiveFireLayer";
import RegionOverlay from "@/components/map/RegionOverlay";
import AlertMarkerLayer from "@/components/map/AlertMarkerLayer";
import { useHeatmapSummary, type HeatPoint } from "@/hooks/useHeatmap";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const ESRI_ATTR = "Map © Esri, HERE, Garmin, OpenStreetMap contributors · Outline © Natural Earth";
const SAT_ATTR = "Imagery © Esri, Maxar, Earthstar Geographics, USDA, USGS, GIS User Community · Outline © Natural Earth";
// Open-Meteo data is CC BY 4.0: credit it and say the risk layer is derived (modelled) from it.
const DATA_ATTR = ' · Risk modelled from <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> weather (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>) · Fires: NASA FIRMS';
const HALF = HEATMAP_CELL_DEG / 2;

interface Hover { x: number; y: number; cell: HeatPoint }
interface Pin { cell: HeatPoint; at: L.LatLng; version: string }

const cellBounds = (p: HeatPoint) => L.latLngBounds([p.lat - HALF, p.lon - HALF], [p.lat + HALF, p.lon + HALF]);

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const riskRef = useRef<RiskLayer | null>(null);
  const hoverBoxRef = useRef<L.Rectangle | null>(null);
  const pinBoxRef = useRef<L.Rectangle | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [pin, setPin] = useState<Pin | null>(null);
  const [, setMoveTick] = useState(0);
  const [zooming, setZooming] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const heatmapVisible = useAppStore((s) => s.heatmapVisible);
  const heatmapOpacity = useAppStore((s) => s.heatmapOpacity);
  const baseMap = useAppStore((s) => s.baseMap);
  const basesRef = useRef<{ dark: L.Layer[]; satellite: L.Layer[] } | null>(null);
  const firmsVisible = useAppStore((s) => s.firmsVisible);
  const alertsVisible = useAppStore((s) => s.alertsVisible);
  const reserve = useAppStore((s) => s.activeReserve);
  const reserveChoice = useAppStore((s) => s.reserveChoice);
  const selectedPoint = useAppStore((s) => s.selectedPoint);
  const flyTo = useAppStore((s) => s.flyTo);
  const setFlyTo = useAppStore((s) => s.setFlyTo);
  const { data: heatmap, points, byCell } = useHeatmapSummary();
  const ready = heatmap?.source === "model";
  const version = heatmap?.generated_at ?? "";
  const versionRef = useRef(version);
  useEffect(() => { versionRef.current = version; }, [version]);
  const outline = useQuery({
    queryKey: ["india-outline"],
    queryFn: () => fetchJson<OutlineGeoJSON>(INDIA_OUTLINE_URL),
    staleTime: Infinity,
  });

  // Map, base layers and the (still empty) risk layer, created once.
  useEffect(() => {
    if (!container.current) return;
    const m = L.map(container.current, {
      center: [INDIA_CENTER[1], INDIA_CENTER[0]],
      zoom: INDIA_ZOOM,
      minZoom: 4, maxZoom: 16,
      zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
      zoomControl: false, attributionControl: false,
      preferCanvas: false,
      maxBounds: L.latLngBounds([0.0, 60.0], [42.0, 104.0]),
      maxBoundsViscosity: 1.0,
    });
    m.fitBounds(INDIA_VIEW, { animate: false }); // all of India on every screen size
    L.control.zoom({ position: "topleft" }).addTo(m);
    L.control.attribution({ position: "bottomright", prefix: false }).addTo(m);
    L.control.scale({ position: "bottomleft", imperial: false, maxWidth: 110 }).addTo(m);
    // Two backgrounds: a dark map for the risk colours (with terrain shading that gives hills and
    // valleys their real shape) and real satellite photos (Esri World Imagery).
    const dark = [
      L.tileLayer(`${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { attribution: ESRI_ATTR + DATA_ATTR, maxNativeZoom: 16 }),
      L.tileLayer(`${ESRI}/Elevation/World_Hillshade_Dark/MapServer/tile/{z}/{y}/{x}`, { maxNativeZoom: 15, opacity: 0.55, className: "terrain-tiles" }),
    ];
    const satellite = [
      L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { attribution: SAT_ATTR + DATA_ATTR, maxNativeZoom: 18 }),
    ];
    basesRef.current = { dark, satellite };
    for (const l of useAppStore.getState().baseMap === "satellite" ? satellite : dark) l.addTo(m);

    // Layer order: base map < risk surface < India outline < cell highlight < place names.
    m.createPane("risk").style.zIndex = "300";
    m.createPane("riskOutline").style.zIndex = "390";
    m.createPane("labels").style.zIndex = "450";
    for (const p of ["risk", "riskOutline", "labels"]) m.getPane(p)!.style.pointerEvents = "none";
    // Place names and borders; on photos a stronger set (boundaries and places) stays readable.
    const darkLabels = L.tileLayer(`${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { pane: "labels", maxNativeZoom: 16 });
    const satLabels = L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { pane: "labels", maxNativeZoom: 18 });
    dark.push(darkLabels);
    satellite.push(satLabels);
    (useAppStore.getState().baseMap === "satellite" ? satLabels : darkLabels).addTo(m);

    const risk = createRiskLayer({
      pane: "risk", className: "risk-layer", opacity: 0, updateWhenZooming: false, keepBuffer: 3,
      bounds: L.latLngBounds(HEATMAP_BOUNDS),
    });
    risk.addTo(m);
    riskRef.current = risk;

    hoverBoxRef.current = L.rectangle([[0, 0], [0, 0]], {
      pane: "riskOutline", interactive: false, color: "#ffffff", weight: 1.25, opacity: 0, fillColor: "#ffffff", fillOpacity: 0,
      className: "risk-hover-box",
    }).addTo(m);
    pinBoxRef.current = L.rectangle([[0, 0], [0, 0]], {
      pane: "riskOutline", interactive: false, color: "#ffffff", weight: 2, opacity: 0, fillOpacity: 0, dashArray: "4 3",
    }).addTo(m);

    const resize = () => { const s = m.getSize(); setSize({ w: s.x, h: s.y }); };
    resize();
    m.on("resize", resize);
    setMap(m);
    return () => {
      m.off("resize", resize);
      m.stop();
      m.remove();
      setMap(null);
      riskRef.current = null; basesRef.current = null; hoverBoxRef.current = null; pinBoxRef.current = null; markerRef.current = null;
    };
  }, []);

  // Switch the background between the dark risk map and satellite photos.
  useEffect(() => {
    const bases = basesRef.current;
    if (!map || !bases) return;
    const [on, off] = baseMap === "satellite" ? [bases.satellite, bases.dark] : [bases.dark, bases.satellite];
    for (const l of off) if (map.hasLayer(l)) map.removeLayer(l);
    for (const l of on) if (!map.hasLayer(l)) l.addTo(map);
    container.current?.classList.toggle("risk-map-satellite", baseMap === "satellite");
  }, [map, baseMap]);

  // India outline drawn as a thin bright line along the edge of the risk surface.
  useEffect(() => {
    if (!map || !outline.data) return;
    const glow = L.geoJSON(outline.data as unknown as GeoJSON.GeoJsonObject, {
      pane: "riskOutline", interactive: false, style: { color: "#0b1220", weight: 4, opacity: 0.55, fill: false },
    }).addTo(map);
    const line = L.geoJSON(outline.data as unknown as GeoJSON.GeoJsonObject, {
      pane: "riskOutline", interactive: false, style: { color: "#e2e8f0", weight: 1.1, opacity: 0.7, fill: false },
    }).addTo(map);
    return () => { map.removeLayer(glow); map.removeLayer(line); };
  }, [map, outline.data]);

  // Risk surface: rebuilt when a new heatmap arrives (the outline is needed to clip it).
  useEffect(() => {
    const layer = riskRef.current;
    if (!map || !layer || !ready || !outline.data) return;
    const rings = allRings(outline.data);
    layer.setData(buildRiskField(points, rings), rings);
  }, [map, ready, points, outline.data]);

  // Show/hide and strength: the layer fades (CSS transition on .risk-layer).
  useEffect(() => {
    riskRef.current?.setOpacity(heatmapVisible && ready && outline.data ? heatmapOpacity : 0);
  }, [map, heatmapVisible, heatmapOpacity, ready, outline.data]);

  // Hover: exact model score of the grid cell under the mouse, with that cell outlined.
  useEffect(() => {
    if (!map) return;
    let frame = 0;
    let dragging = false;
    const box = hoverBoxRef.current!;
    const clear = () => {
      setHover(null);
      box.setStyle({ opacity: 0, fillOpacity: 0 });
      container.current?.style.removeProperty("cursor");
    };
    const onMove = (e: L.LeafletMouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cell = !dragging && useAppStore.getState().heatmapVisible ? byCell.get(cellKey(e.latlng.lat, e.latlng.lng)) : undefined;
        if (!cell) return clear();
        setHover({ x: e.containerPoint.x, y: e.containerPoint.y, cell });
        box.setBounds(cellBounds(cell));
        box.setStyle({ opacity: 0.9, fillOpacity: 0.08 });
        if (container.current) container.current.style.cursor = useAppStore.getState().predictionMode ? "crosshair" : "pointer";
      });
    };
    const onDragStart = () => { dragging = true; cancelAnimationFrame(frame); clear(); };
    const onDragEnd = () => { dragging = false; };
    const onOut = () => { cancelAnimationFrame(frame); clear(); };
    map.on("mousemove", onMove);
    map.on("mouseout", onOut);
    map.on("dragstart", onDragStart);
    map.on("dragend", onDragEnd);
    return () => {
      cancelAnimationFrame(frame);
      map.off("mousemove", onMove); map.off("mouseout", onOut); map.off("dragstart", onDragStart); map.off("dragend", onDragEnd);
    };
  }, [map, byCell]);

  // Click: in prediction mode pick a point; otherwise pin the cell's card.
  useEffect(() => {
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      const st = useAppStore.getState();
      if (st.predictionMode) { st.setSelectedPoint({ lat: e.latlng.lat, lon: e.latlng.lng }); return; }
      const cell = st.heatmapVisible ? byCell.get(cellKey(e.latlng.lat, e.latlng.lng)) : undefined;
      setPin(cell ? { cell, at: e.latlng, version: versionRef.current } : null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPin(null);
      const st = useAppStore.getState();
      if (st.predictionMode && !st.selectedPoint) st.setPredictionMode(false); // leave "Click the map"
    };
    map.on("click", onClick);
    window.addEventListener("keydown", onKey, true); // first in line: Leaflet keeps the key once a popup was open
    return () => { map.off("click", onClick); window.removeEventListener("keydown", onKey, true); };
  }, [map, byCell]);

  // The pinned card closes when a new heatmap arrives or the layer is hidden.
  const activePin = pin && heatmapVisible && pin.version === version ? pin : null;

  // Pinned cell outline; the card follows the map while it moves and hides during zoom animations.
  useEffect(() => {
    const box = pinBoxRef.current;
    if (!map || !box) return;
    if (!activePin) { box.setStyle({ opacity: 0 }); return; }
    box.setBounds(cellBounds(activePin.cell));
    box.setStyle({ opacity: 0.95 });
    const onMove = () => setMoveTick((n) => n + 1);
    map.on("move", onMove);
    return () => { map.off("move", onMove); };
  }, [map, activePin]);

  useEffect(() => {
    if (!map) return;
    const start = () => setZooming(true);
    const end = () => setZooming(false);
    map.on("zoomstart", start);
    map.on("zoomend", end);
    return () => { map.off("zoomstart", start); map.off("zoomend", end); };
  }, [map]);

  // Zoom to the chosen reserve's real outline, or back to all of India.
  const firstView = useRef(true);
  useEffect(() => {
    if (!map) return;
    if (firstView.current) { firstView.current = false; if (!reserve) return; }
    if (reserve) map.flyToBounds(L.latLngBounds(reserve.bounds), { padding: [60, 60], duration: 1.0, maxZoom: 12 });
    else map.flyToBounds(INDIA_VIEW, { duration: 0.8 });
  }, [map, reserve, reserveChoice]);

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

  // Hover card sits beside the cursor and flips to stay on screen.
  const CARD_W = 224, CARD_H = 150;
  const hoverPos = hover && {
    left: hover.x + 18 + CARD_W > size.w ? hover.x - 18 - CARD_W : hover.x + 18,
    top: hover.y + 18 + CARD_H > size.h ? hover.y - 12 - CARD_H : hover.y + 18,
  };
  const showHover = hover && hoverPos && !(activePin && activePin.cell === hover.cell);
  // Pinned card sits just above its cell.
  let pinPos: { left: number; top: number; arrow: number } | null = null;
  if (activePin && map && !zooming) {
    const c = map.latLngToContainerPoint([activePin.cell.lat, activePin.cell.lon]);
    const n = map.latLngToContainerPoint([activePin.cell.lat + HALF, activePin.cell.lon]);
    // Keep the whole card on the screen (it is 224 px wide and about 190 px high); the small arrow stays at the cell.
    const left = Math.min(Math.max(c.x, CARD_W / 2 + 8), Math.max(size.w - CARD_W / 2 - 8, CARD_W / 2 + 8));
    pinPos = { left, top: Math.max(n.y - 10, 200), arrow: Math.min(Math.max(c.x - left, -CARD_W / 2 + 16), CARD_W / 2 - 16) };
  }

  return (
    <>
      <div ref={container} className="risk-map absolute inset-0 z-0 bg-[#1f1f1f]" />
      <ActiveFireLayer map={map} visible={firmsVisible} />
      <RegionOverlay map={map} reserveId={reserve?.id ?? null} />
      <AlertMarkerLayer map={map} visible={alertsVisible} />
      {showHover && (
        <div className="pointer-events-none absolute z-[35] transition-[left,top] duration-75 ease-out" style={hoverPos}>
          <RiskCellCard lat={hover.cell.lat} lon={hover.cell.lon} risk={hover.cell.risk} />
        </div>
      )}
      {activePin && pinPos && (
        <div className="absolute z-[36] -translate-x-1/2 -translate-y-full" style={{ left: pinPos.left, top: pinPos.top }}>
          <RiskCellCard
            lat={activePin.cell.lat} lon={activePin.cell.lon} risk={activePin.cell.risk} pinned
            onClose={() => setPin(null)}
            onCheck={() => {
              useAppStore.setState({ predictionMode: true, selectedPoint: { lat: activePin.at.lat, lon: activePin.at.lng } });
              setPin(null);
            }}
          />
          <div className="relative mx-auto h-2.5 w-2.5 -translate-y-1.5 rotate-45 bg-slate-950/85" style={{ left: pinPos.arrow }} />
        </div>
      )}
      {ready && heatmapVisible && (
        <p className="pointer-events-none absolute bottom-1.5 left-1/2 z-[5] hidden -translate-x-1/2 text-[10px] text-white/70 min-[1700px]:block">
          Colours blend between 0.5° cell centres · hover a cell for its exact model score
        </p>
      )}
    </>
  );
}
