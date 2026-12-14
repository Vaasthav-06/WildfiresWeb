"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/fetchJson";

/** A reserve from /forestReserves.geojson (OpenStreetMap outlines, or approximate study rectangles). */
export interface Reserve {
  id: string;
  name: string;
  state: string;
  area: string;
  official: boolean;
  bounds: [[number, number], [number, number]]; // [[south, west], [north, east]] of the real outline
}

type Geo = { features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[] };

function bounds(geometry: Geo["features"][number]["geometry"]): Reserve["bounds"] {
  let s = 90, w = 180, n = -90, e = -180;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [lon, lat] = c as number[];
      s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  walk(geometry.coordinates);
  return [[s, w], [n, e]];
}

export function useReserves() {
  return useQuery({
    queryKey: ["json", "/forestReserves.geojson", ""],
    queryFn: () => fetchJson<Geo>("/forestReserves.geojson"),
    staleTime: Infinity,
    select: (gj): Reserve[] => gj.features.map((f) => ({
      id: f.properties.id,
      name: f.properties.name,
      state: f.properties.state,
      area: f.properties.area,
      official: f.properties.type === "boundary",
      bounds: bounds(f.geometry),
    })),
  });
}
