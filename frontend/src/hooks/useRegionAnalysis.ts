"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchWithLiveWeather } from "@/lib/liveWeather";
import { getRegion } from "@/lib/regions";
import type { RegionAnalysisResponse } from "@/lib/regionTypes";

async function fetchRegionAnalysis(region: string, signal: AbortSignal): Promise<RegionAnalysisResponse> {
  const url = api(`/api/v1/region-analysis/${region}`);
  const at = getRegion(region)?.scorePoint; // the same point the server scores (data/regions.json)
  const res = at ? await fetchWithLiveWeather(url, at.lat, at.lon, signal) : await fetch(url, { signal });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(typeof body?.detail === "string" ? body.detail : "Cannot reach the server");
  }
  return res.json();
}

export function useRegionAnalysis(region: string | null) {
  return useQuery({
    queryKey: ["region-analysis", region],
    queryFn: ({ signal }) => fetchRegionAnalysis(region!, signal),
    enabled: !!region,
    staleTime: 5 * 60_000, // the server keeps the same answer for 5 minutes
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
