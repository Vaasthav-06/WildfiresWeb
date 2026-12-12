"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import type { Analysis, PointInfo, RegionsResponse } from "@/lib/encroachment";

export function useEncroachmentRegions() {
  return useQuery({
    queryKey: ["encroachment", "regions"],
    queryFn: () => fetchJson<RegionsResponse>(api("/api/v1/encroachment/regions"), { timeoutMs: 20_000 }),
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Change analysis of a reserve between two years. A pair analysed before loads at once;
 *  a new pair is computed on the server first (up to about a minute for the largest reserve). */
export function useEncroachmentAnalysis(region: string | null, before: number | null, after: number | null) {
  return useQuery({
    queryKey: ["encroachment", "analysis", region, before, after],
    queryFn: ({ signal }) =>
      // `r=2`: skips copies cached by browsers before responses were revalidated (ETag).
      fetchJson<Analysis>(api(`/api/v1/encroachment/${region}/analysis?before=${before}&after=${after}&r=2`), { timeoutMs: 180_000, signal }),
    enabled: !!region && before !== null && after !== null && before < after,
    staleTime: Infinity,
    gcTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    retry: 0,
  });
}

export function usePointInfo(region: string | null, before: number | null, after: number | null, at: { lat: number; lon: number } | null) {
  return useQuery({
    queryKey: ["encroachment", "point", region, before, after, at?.lat, at?.lon],
    queryFn: ({ signal }) =>
      fetchJson<PointInfo>(api(`/api/v1/encroachment/${region}/point?before=${before}&after=${after}&lat=${at!.lat}&lon=${at!.lon}`), { signal }),
    enabled: !!region && !!at && before !== null && after !== null,
    staleTime: Infinity,
    retry: 0,
  });
}
