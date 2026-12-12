"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import type { AreaResult, Bounds, ZonesResponse } from "@/lib/deforestation";

/** All monitored reserves with their measured yearly NDVI, in one request. */
export function useVegetationZones() {
  return useQuery({
    queryKey: ["deforestation", "zones"],
    queryFn: () => fetchJson<ZonesResponse>(api("/api/v1/deforestation/zones"), { timeoutMs: 30_000 }),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/** Live Sentinel-2 measurement of a drawn rectangle (several seasons; can take up to a minute). */
export function useAreaAnalysis() {
  return useMutation({
    mutationKey: ["deforestation", "area"],
    mutationFn: (b: Bounds) =>
      fetchJson<AreaResult>(api("/api/v1/deforestation/analyze-area"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b),
        timeoutMs: 180_000,
      }),
  });
}
