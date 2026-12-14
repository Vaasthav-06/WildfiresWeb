"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { useActiveFires } from "@/hooks/useActiveFires";

const CONF_COLOR: Record<string, string> = { h: "#FF3B30", n: "#FF9500", l: "#FFCC00" };
const CONF_LABEL: Record<string, string> = { h: "High", n: "Nominal", l: "Low" };

function radius(conf: string, frp: number) {
  return (conf === "h" ? 5 : conf === "n" ? 4 : 3) + (frp > 50 ? 3 : frp > 10 ? 1 : 0);
}

interface Props { map: L.Map | null; visible: boolean }

/** NASA FIRMS fire detections, drawn on one canvas so hundreds of points stay smooth. */
export default function ActiveFireLayer({ map, visible }: Props) {
  // Fetched only once the layer is switched on; React Query keeps the data while it is off.
  const { data } = useActiveFires(visible);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const rendererRef = useRef<L.Canvas | null>(null);

  useEffect(() => {
    if (!map || !data) return;
    rendererRef.current ??= L.canvas({ padding: 0.3 });
    const group = L.layerGroup();
    for (const d of data.fires) {
      const color = CONF_COLOR[d.confidence] ?? CONF_COLOR.l;
      L.circleMarker([d.lat, d.lon], {
        renderer: rendererRef.current, radius: radius(d.confidence, d.frp),
        color: "#ffffff", weight: 0.8, fillColor: color, fillOpacity: 0.9,
      }).bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.6;color:#334155">` +
        `<div style="font-weight:700;color:#DC2626;margin-bottom:4px">Satellite fire detection</div>` +
        `${d.lat.toFixed(4)}, ${d.lon.toFixed(4)}<br>` +
        `Fire radiative power: <b>${d.frp} MW</b><br>` +
        `Brightness: <b>${d.brightness} K</b><br>` +
        `Confidence: <b>${CONF_LABEL[d.confidence] ?? d.confidence}</b><br>` +
        `Date (UTC): ${d.date}<br>` +
        `<span style="color:#94a3b8">NASA FIRMS, VIIRS NOAA-20</span></div>`,
      ).addTo(group);
    }
    layerRef.current = group;
    return () => { map.removeLayer(group); layerRef.current = null; };
  }, [map, data]);

  useEffect(() => {
    const g = layerRef.current;
    if (!map || !g) return;
    if (visible) g.addTo(map); else map.removeLayer(g);
  }, [map, visible, data]);

  return null;
}
