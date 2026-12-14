"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchWithLiveWeather } from "@/lib/liveWeather";
import type { RegionAnalysisResponse } from "@/lib/regionTypes";

// Must match REGION_CENTERS in backend/routers/region_analysis.py (the point the server scores).
const CENTERS: Record<string, [number, number]> = {
  corbett: [29.39, 79.28],
  similipal: [22.23, 86.41],
  jyotikuchi: [26.17, 91.77],
  laisong: [25.85, 92.95],
  kukrail: [26.905, 80.982],
};

async function fetchRegionAnalysis(region: string): Promise<RegionAnalysisResponse> {
  const url = api(`/api/v1/region-analysis/${region}`);
  const center = CENTERS[region];
  const res = center ? await fetchWithLiveWeather(url, ...center) : await fetch(url);
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || "Failed to fetch region analysis");
  }
  return res.json();
}

export function useRegionAnalysis(region: string | null) {
  return useQuery({
    queryKey: ["region-analysis", region],
    queryFn: () => {
      console.log(`[RegionAnalysis] Fetching data for region: ${region}`);
      return fetchRegionAnalysis(region!);
    },
    enabled: region !== null && region.length > 0,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
    throwOnError: false,
  });
}
