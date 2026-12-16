"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { useQueryFetch } from "@/hooks/useQueryFetch";
import { escapeHtml } from "@/lib/escapeHtml";

interface Props { map: L.Map | null; reserveId: string | null }

/** Draws the outline of the chosen reserve (OpenStreetMap boundary, or a dashed approximate study area). */
export default function RegionOverlay({ map, reserveId }: Props) {
  const qf = useQueryFetch();
  const layerRef = useRef<L.GeoJSON | null>(null);

  useEffect(() => {
    if (!map || !reserveId) return;
    let alive = true;
    qf("/forestReserves.geojson").then((data) => {
      if (!alive) return;
      const layer = L.geoJSON(data as never, {
        filter: (f) => f.properties?.id === reserveId,
        style: (f) => ({
          color: "#4ADE80", weight: 2.5, fillColor: "#22C55E", fillOpacity: 0.08,
          dashArray: f?.properties?.type === "boundary" ? undefined : "6 6",
        }),
        onEachFeature: (f, l) => l.bindTooltip(
          `${escapeHtml(f.properties.name)}${f.properties.type === "boundary" ? "" : " (approximate area)"}`, { sticky: true }),
      });
      layer.addTo(map);
      layerRef.current = layer;
    }).catch(() => {});
    return () => {
      alive = false;
      if (layerRef.current) { map.removeLayer(layerRef.current); layerRef.current = null; }
    };
  }, [map, reserveId, qf]);

  return null;
}
