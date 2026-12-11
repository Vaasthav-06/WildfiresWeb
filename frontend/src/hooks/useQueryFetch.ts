"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/lib/fetchJson";

type Init = RequestInit & { timeoutMs?: number };

/**
 * Imperative JSON loader for map components (Leaflet effects).
 * Goes through React Query so identical requests (e.g. /forestReserves.geojson)
 * are cached and de-duplicated across components. Rejects on non-2xx.
 */
export function useQueryFetch() {
  const qc = useQueryClient();
  return useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <T = any>(url: string, init?: Init, staleTime = 300_000): Promise<T> => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? "";
      return qc.fetchQuery({
        queryKey: ["json", url, auth],
        queryFn: () => fetchJson<T>(url, init),
        staleTime,
        retry: false,
      });
    },
    [qc],
  );
}
