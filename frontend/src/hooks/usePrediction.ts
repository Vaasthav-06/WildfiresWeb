"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/constants";
import { fetchWithLiveWeather } from "@/lib/liveWeather";

async function fetchPrediction(lat: number, lon: number, signal: AbortSignal) {
  const res = await fetchWithLiveWeather(api(`/api/v1/predict?lat=${lat}&lon=${lon}`), lat, lon, signal);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail ?? "Could not get a prediction. Check that the server is running.");
  }
  return res.json();
}

export function usePrediction(lat: number | null, lon: number | null) {
  return useQuery({
    queryKey: ["prediction", lat, lon],
    queryFn: ({ signal }) => fetchPrediction(lat!, lon!, signal),
    enabled: lat !== null && lon !== null,
    staleTime: 60_000,
    retry: false,
  });
}
