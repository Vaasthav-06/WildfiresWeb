"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { ApiError, fetchJson } from "@/lib/fetchJson";

export interface Alert {
  key: string;
  zone_id: string;
  zone_name: string;
  state: string;
  lat: number;
  lon: number;
  brightness: number;
  frp: number;
  /** false when NASA gave no fire power for this detection (frp is then 0). */
  frp_reported?: boolean;
  confidence: string;
  date: string;
  /** When the satellite saw the fire (UTC). */
  detected_at: string;
  status: string;
}

export interface ZoneSummary {
  zone_id: string;
  zone_name: string;
  state: string;
  alert_count: number;
  max_frp: number;
  high_confidence: number;
  status: "safe" | "watch" | "active" | "unknown";
}

export interface AlertList { alerts: Alert[]; total: number; updated: string }

const NO_FEED = "NASA fire data cannot be reached right now";

/** An empty list means "no fires" only when NASA answered; otherwise this fails, so no page can say "clear". */
async function fetchAlerts(signal: AbortSignal): Promise<AlertList> {
  const d = await fetchJson<{ alerts: Alert[]; count: number; total?: number; available?: boolean; updated?: string }>(
    api("/api/v1/alerts?limit=100"), { signal });
  if (d.available === false) throw new ApiError(NO_FEED, 503);
  return { alerts: d.alerts, total: d.total ?? d.count, updated: d.updated ?? "" };
}

async function fetchSummary(signal: AbortSignal): Promise<ZoneSummary[]> {
  const d = await fetchJson<{ zones: ZoneSummary[] }>(api("/api/v1/alerts/summary"), { signal });
  return d.zones;
}

export function useAlerts() {
  return useQuery({
    queryKey: ["alerts"],
    queryFn: ({ signal }) => fetchAlerts(signal),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
    retry: 1,
  });
}

export function useAlertSummary() {
  return useQuery({
    queryKey: ["alerts-summary"],
    queryFn: ({ signal }) => fetchSummary(signal),
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    staleTime: 60_000,
    retry: 1,
  });
}
