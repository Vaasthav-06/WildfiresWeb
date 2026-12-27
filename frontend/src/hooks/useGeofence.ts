"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import type { FencesResponse, FiresResponse, HistoryIndex, PastFire } from "@/lib/geofence";

/** Fence polygons + watch rings: static, loaded once per visit. */
export function useFences() {
  return useQuery({
    queryKey: ["geofence", "fences"],
    queryFn: () => fetchJson<FencesResponse>(api("/api/v1/geofence/fences"), { timeoutMs: 20_000 }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** Live NASA FIRMS fires inside or near the fences. Server caches for 15 min; we refresh every 5. */
export function useLiveFires(days: number) {
  return useQuery({
    queryKey: ["geofence", "fires", days],
    queryFn: ({ signal }) => fetchJson<FiresResponse>(api(`/api/v1/geofence/fires?days=${days}`), { timeoutMs: 60_000, signal }),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useFireHistory() {
  return useQuery({
    queryKey: ["geofence", "history"],
    queryFn: () => fetchJson<HistoryIndex>("/gis/fire_history/index.json"),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** Past fire points for one region; only fetched when the layer is switched on. */
export function usePastFires(region: string, enabled: boolean) {
  return useQuery({
    queryKey: ["geofence", "past", region],
    queryFn: () => fetchJson<{ points: PastFire[] }>(`/gis/fire_history/${region}.json`, { timeoutMs: 30_000 }).then((d) => d.points),
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** OpenStreetMap villages, roads, water and offices for one region. */
export function useOsmLayers(region: string) {
  return useQuery({
    queryKey: ["geofence", "osm", region],
    queryFn: ({ signal }) => fetchJson<GeoJSON.FeatureCollection>(`/gis/${region}_layers.geojson`, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
