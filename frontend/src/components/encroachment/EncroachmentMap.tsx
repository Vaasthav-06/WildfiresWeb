"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { RegionConfig } from "./encroachmentData";
import type { LayerKey } from "./LayerSwitcher";
import { useQueryFetch } from "@/hooks/useQueryFetch";

/** GeoJSON feature returned by the /analysis endpoint */
export interface ChangeFeature {
  type: "Feature";
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] };
  properties: {
    id: string;
    label: string;
    type: string;
    area_ha: number;
    /** Kukrail-specific evidence tier (1 = Moderate, 2 = High, 3 = Very High) */
    tier?: number;
    /** Heuristic evidence score 0–13 */
    enc_score?: number;
    /** First year the pixel was flagged under the dating rule */
    first_year?: number;
    /** ΔNDVI between 2021 and 2026 */
    NDVI_change?: number;
    /** Persistence count – years with NDVI loss relative to 2021 */
    persistence?: number;
  };
}

/** Standard bi-temporal change class colours (all regions) */
const CHANGE_COLORS: Record<string, string> = {
  forest_degradation:    "#F97316",
  deforestation:         "#DC2626",
  new_agriculture:       "#EAB308",
  new_settlement:        "#7C3AED",
  burn_disturbance:      "#7F1D1D",
  forest_loss_candidate: "#EF4444",
};

/** Kukrail Tier → colour mapping (from the report) */
const TIER_COLORS: Record<number, string> = {
  1: "#FACC15",  // Tier 1 – Moderate  (score 5–6)  – amber/yellow
  2: "#FB923C",  // Tier 2 – High      (score 7–8)  – orange
  3: "#DC2626",  // Tier 3 – Very High (score 9–13) – red
};

/** Derive display colour: tier wins if present, else fall back to change-type */
function featureColor(feat: ChangeFeature): string {
  if (feat.properties.tier !== undefined) {
    return TIER_COLORS[feat.properties.tier] ?? "#EF4444";
  }
  return CHANGE_COLORS[feat.properties.type] ?? "#EF4444";
}

/** Build the Kukrail evidence tooltip body */
function buildTooltipHtml(feat: ChangeFeature, color: string): string {
  const p = feat.properties;
  const tierLabel = p.tier
    ? ["", "Moderate Evidence (Tier 1)", "High Evidence (Tier 2)", "Very High Evidence (Tier 3)"][p.tier] ?? `Tier ${p.tier}`
    : p.label;

  let html = `<div style="font-family:Inter,sans-serif;font-size:12px;min-width:200px">
    <b style="color:${color}">${tierLabel}</b><br/>
    ${p.area_ha.toFixed(2)} ha · field verification required`;

  if (p.enc_score !== undefined) {
    html += `<br/><span style="color:#94a3b8;font-size:11px">Evidence score: <b>${p.enc_score}/13</b></span>`;
  }
  if (p.NDVI_change !== undefined) {
    html += `<br/><span style="color:#94a3b8;font-size:11px">ΔNDVI: <b style="color:${p.NDVI_change < -0.2 ? '#DC2626' : '#f97316'}">${p.NDVI_change.toFixed(3)}</b></span>`;
  }
  if (p.first_year && p.first_year > 0) {
    html += `<br/><span style="color:#94a3b8;font-size:11px">First flagged: <b>${p.first_year}</b></span>`;
  }
  if (p.persistence !== undefined) {
    html += `<br/><span style="color:#94a3b8;font-size:11px">Loss years: <b>${p.persistence}</b></span>`;
  }

  html += "</div>";
  return html;
}

interface Props {
  region: RegionConfig;
  indexTileUrl: string | null;
  showEncroachment: boolean;
  showGrid: boolean;
  changeFeatures: ChangeFeature[];
  activeLayer: LayerKey;
  beforeYear: number;
  afterYear: number;
}

export default function EncroachmentMap({
  region,
  indexTileUrl,
  showEncroachment,
  showGrid,
  changeFeatures,
  activeLayer,
  beforeYear,
  afterYear,
}: Props) {
  const qf = useQueryFetch();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef        = useRef<L.Map | null>(null);
  const baseLayerRef  = useRef<L.TileLayer | null>(null);
  const indexLayerRef = useRef<L.TileLayer | null>(null);
  const boundaryRef   = useRef<L.Layer | null>(null);
  const changeRef     = useRef<L.LayerGroup | null>(null);
  const gridRef       = useRef<L.Layer | null>(null);
  const [boundaryFeatures, setBoundaryFeatures] = useState<GeoJSON.Feature[] | null>(null);

  // Suppress unused-var warning for activeLayer and beforeYear — they're
  // consumed by the parent but kept in Props for potential future use here.
  void activeLayer;
  void beforeYear;
  void afterYear;

  // ── Initialise map once ─────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: region.center,
      zoom:   region.zoom,
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: true,
    });

    // High-resolution true-colour satellite basemap.
    baseLayerRef.current = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      }
    ).addTo(map);

    // Labels pane (above index overlay)
    const labelsPane = map.createPane("labelsPane");
    labelsPane.style.zIndex = "650";
    labelsPane.style.pointerEvents = "none";
    L.tileLayer(
      "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      { opacity: 0.8, pane: "labelsPane", maxZoom: 19 }
    ).addTo(map);

    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.attribution({ position: "bottomleft" }).addTo(map);

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fly to region ───────────────────────────────────────────────────────
  useEffect(() => {
    mapRef.current?.setView(region.center, region.zoom, { animate: true, duration: 0.8 });
  }, [region]);

  // ── Boundary outline ────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    boundaryRef.current?.removeFrom(map);

    // Try the per-region boundary file first, then fall back to forestReserves.geojson
    const boundaryUrl = `/gis/boundaries/${region.id}_boundary.geojson`;

    const renderBoundary = (features: unknown[]) => {
      if (mapRef.current !== map) return;
      if (!features || features.length === 0) return;
      setBoundaryFeatures(features as GeoJSON.Feature[]);
      const layer = L.geoJSON(features as GeoJSON.Feature[], {
        style: {
          color: region.multiYearScreening ? "#FB923C" : "#22C55E",
          weight: 2.5,
          fillColor: region.multiYearScreening ? "#FB923C" : "#22C55E",
          fillOpacity: region.multiYearScreening ? 0.06 : 0.04,
          dashArray: "8 5",
        },
      });
      layer.bindTooltip(`<b>${region.name}</b>${region.multiYearScreening ? "<br/><span style='color:#FB923C;font-size:10px'>Multi-Year Screening Active</span>" : ""}`);
      layer.addTo(map);
      boundaryRef.current = layer;
    };

    // Try per-region boundary file
    qf(boundaryUrl)
      .then((data) => {
        const features = data.features as unknown[];
        if (features?.length > 0) {
          renderBoundary(features);
        } else {
          throw new Error("empty");
        }
      })
      .catch(() => {
        // Fallback: filter from shared forestReserves.geojson
        qf("/forestReserves.geojson")
          .then((data) => {
            const filtered = (data.features as unknown[]).filter(
              (f: unknown) => (f as { properties?: { id?: string } })?.properties?.id === region.id
            );
            if (filtered.length > 0) renderBoundary(filtered);
          })
          .catch((err) => console.error("Failed to load boundary:", err));
      });
  }, [region]);

  // ── Index overlay tile layer ────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (indexLayerRef.current) {
      indexLayerRef.current.removeFrom(map);
      indexLayerRef.current = null;
    }

    if (!indexTileUrl) return;

    const pane = map.getPane("overlayPane");
    if (pane) pane.style.zIndex = "400";

    indexLayerRef.current = L.tileLayer(indexTileUrl, {
      maxZoom: 18,
      opacity: 0.62,
      crossOrigin: true,
    }).addTo(map);
  }, [indexTileUrl]);

  // ── Change polygons ─────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    changeRef.current?.removeFrom(map);
    if (!showEncroachment || !changeFeatures.length) return;

    const group = L.layerGroup();
    changeFeatures.forEach((feat) => {
      const color = featureColor(feat);
      const layer = L.geoJSON(feat as GeoJSON.Feature, {
        style: {
          color,
          weight: feat.properties.tier !== undefined ? 2.5 : 2,
          fillColor: color,
          fillOpacity: feat.properties.tier === 3 ? 0.55 : 0.45,
        },
      });
      layer.bindTooltip(buildTooltipHtml(feat, color), { sticky: true });
      layer.addTo(group);
    });
    group.addTo(map);
    changeRef.current = group;
  }, [changeFeatures, showEncroachment]);

  // ── Grid overlay ─────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    gridRef.current?.removeFrom(map);
    if (!showGrid || !boundaryFeatures?.length) return;

    import("@turf/turf").then((turf) => {
      const featureCollection = turf.featureCollection(boundaryFeatures);
      const bbox = turf.bbox(featureCollection);
      const grid = turf.squareGrid(bbox, 0.4, { units: "kilometers" });

      const layer = L.geoJSON(grid, {
        style: {
          color: "#0ea5e9",
          weight: 1,
          fillOpacity: 0,
          opacity: 0.3,
          dashArray: "4 4",
        },
        interactive: false,
      });
      layer.addTo(map);
      gridRef.current = layer;
    }).catch(err => console.error("Failed to load turf for grid:", err));
  }, [showGrid, boundaryFeatures]);

  return <div ref={containerRef} className="absolute inset-0 z-0" />;
}
