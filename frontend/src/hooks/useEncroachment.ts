"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/fetchJson";
import type { Analysis, RegionsResponse } from "@/lib/encroachment";

// The results are static files made by scripts/data/export_landcover_static.py: the deployed server has
// neither the satellite images nor the memory to analyse them.
export function useEncroachmentRegions() {
  return useQuery({
    queryKey: ["encroachment", "regions"],
    queryFn: () => fetchJson<RegionsResponse>("/landcover/regions.json", { timeoutMs: 20_000 }),
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Saved change analysis of a reserve between two years. */
export function useEncroachmentAnalysis(region: string | null, before: number | null, after: number | null) {
  return useQuery({
    queryKey: ["encroachment", "analysis", region, before, after],
    queryFn: ({ signal }) => fetchJson<Analysis>(`/landcover/${region}/${before}-${after}.json`, { timeoutMs: 60_000, signal }),
    enabled: !!region && before !== null && after !== null && before < after,
    staleTime: Infinity,
    gcTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    retry: 0,
  });
}

/** Corner coordinates of a reserve's map images. */
export function useImageBounds(region: string | null) {
  return useQuery({
    queryKey: ["encroachment", "bounds", region],
    queryFn: () => fetchJson<[[number, number], [number, number]]>(`/landcover/${region}/bounds.json`),
    enabled: !!region,
    staleTime: Infinity,
  });
}
