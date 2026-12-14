"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";

export interface FireDetection { lat: number; lon: number; brightness: number; frp: number; date: string; confidence: string }

type Ring = [number, number][];

function inside(px: number, py: number, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function outerRings(gj: { features: { geometry: { type: string; coordinates: unknown } }[] }): Ring[] {
  const out: Ring[] = [];
  for (const { geometry: g } of gj.features) {
    const polys = g.type === "Polygon" ? [g.coordinates as Ring[]] : g.type === "MultiPolygon" ? (g.coordinates as Ring[][]) : [];
    for (const poly of polys) out.push(poly[0]);
  }
  return out;
}

/**
 * NASA FIRMS detections (VIIRS NOAA-20 near real time, last 24 h) kept to mainland India
 * (Natural Earth 1:10m outline, the research paper's study domain). Loaded only when `enabled`.
 */
export function useActiveFires(enabled: boolean) {
  return useQuery({
    queryKey: ["active-fires"],
    enabled,
    staleTime: 15 * 60_000,
    refetchInterval: enabled ? 15 * 60_000 : false,
    queryFn: async () => {
      const [fd, gj] = await Promise.all([
        fetchJson<{ detections: FireDetection[]; updated: string }>(api("/api/v1/firms")),
        fetchJson<Parameters<typeof outerRings>[0]>("/india_ne10m_mainland.geojson"),
      ]);
      const rings = outerRings(gj);
      const fires = (fd.detections ?? []).filter((d) => rings.some((r) => inside(d.lon, d.lat, r)));
      return { fires, updated: fd.updated };
    },
  });
}
