"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { ApiError, fetchJson } from "@/lib/fetchJson";
import { INDIA_OUTLINE_URL, inside, outerRings, type OutlineGeoJSON } from "@/lib/indiaOutline";

export interface FireDetection {
  lat: number; lon: number; brightness: number; frp: number; date: string; confidence: string;
  time_utc: string; satellite: string; instrument: string; daynight: string;
  /** false when NASA FIRMS gave no fire radiative power for this detection (frp is then 0). */
  frp_reported?: boolean;
}

/**
 * NASA FIRMS detections (VIIRS NOAA-20/21, Suomi NPP and MODIS near real time, last 24 h) kept to mainland India
 * (Natural Earth 1:10m outline, the research paper's study domain). Loaded only when `enabled`.
 */
export function useActiveFires(enabled: boolean) {
  return useQuery({
    queryKey: ["active-fires"],
    enabled,
    staleTime: 15 * 60_000,
    refetchInterval: enabled ? 15 * 60_000 : false,
    queryFn: async ({ signal }) => {
      const [fd, gj] = await Promise.all([
        fetchJson<{ detections: FireDetection[]; updated: string; available?: boolean }>(api("/api/v1/firms"), { signal, timeoutMs: 30_000 }),
        fetchJson<OutlineGeoJSON>(INDIA_OUTLINE_URL),
      ]);
      // No download time = NASA could not be reached. That is not the same as "no fires".
      if (fd.available === false || !fd.updated) throw new ApiError("NASA fire data cannot be reached right now", 503);
      const rings = outerRings(gj);
      const fires = (fd.detections ?? []).filter((d) => rings.some((r) => inside(d.lon, d.lat, r)));
      return { fires, updated: fd.updated };
    },
  });
}
