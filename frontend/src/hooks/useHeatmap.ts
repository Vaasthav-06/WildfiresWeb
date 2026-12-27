"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import { RISK_BANDS, cellKey, riskBand } from "@/lib/risk";

export interface HeatPoint { lat: number; lon: number; risk: number }
export interface HeatmapResponse {
  points: HeatPoint[];
  generated_at: string;
  /** Hour of the weather used (12:00 UTC the day before). Empty for maps made by the older method. */
  weather_time?: string | null;
  source: "model" | "pending" | "unavailable";
  missing_points: number;
  /** Set when the last heatmap is too old to be shown as today's risk. */
  expired_at?: string | null;
}

export function useHeatmap() {
  return useQuery({
    queryKey: ["heatmap"],
    queryFn: ({ signal }) => fetchJson<HeatmapResponse>(api("/api/v1/heatmap"), { signal, timeoutMs: 90_000 }), // free hosting can take a minute to wake up
    staleTime: 120_000,
    // While the backend is still building its first heatmap, check again soon instead of in 5 minutes.
    refetchInterval: (query) => (query.state.data?.source === "model" ? 300_000 : 20_000),
    refetchIntervalInBackground: false,
  });
}

/** Numbers worked out once per heatmap: cells per band, top cells and a lookup by cell. */
export function useHeatmapSummary() {
  const { data } = useHeatmap();
  return useMemo(() => {
    const points = data?.points ?? [];
    const counts: Record<string, number> = Object.fromEntries(RISK_BANDS.map((b) => [b.key, 0]));
    const byCell = new Map<string, HeatPoint>();
    for (const p of points) {
      counts[riskBand(p.risk).key]++;
      byCell.set(cellKey(p.lat, p.lon), p);
    }
    const top = [...points].sort((a, b) => b.risk - a.risk).slice(0, 5);
    return { data, points, counts, byCell, top, total: points.length };
  }, [data]);
}
