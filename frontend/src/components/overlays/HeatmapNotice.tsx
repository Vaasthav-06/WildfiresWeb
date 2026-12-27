"use client";

import { AlertTriangle, Loader2 } from "lucide-react";
import { useHeatmap } from "@/hooks/useHeatmap";
import { useLang } from "@/components/auth/LanguageProvider";
import { fmtIST } from "@/lib/geofence";

// Says why the fire risk map is empty or incomplete. Nothing is estimated in its place.
export default function HeatmapNotice() {
  const { t, tx } = useLang();
  const { data, isError, isLoading } = useHeatmap();

  let message: string | null = null;
  let busy = false;
  if (isLoading) { message = t("dashboard", "loading"); busy = true; }
  else if (isError && !data) message = tx("Could not load the fire risk map. Check that the server is running.");
  else if (data?.source === "pending") { message = tx("The fire risk map is being built from the weather data. This takes a few minutes."); busy = true; }
  else if (data?.expired_at) message = `The last fire risk map (${fmtIST(data.expired_at)}) is too old to show as today's risk. A new one will appear by itself.`;
  else if (data?.source === "unavailable") message = tx("The fire risk map is not available: no weather data right now.");
  else if (data?.missing_points) message = `${data.missing_points} ${t("dashboard", "missing")}`;

  if (!message) return null;
  return (
    <div
      role="status"
      className="absolute left-1/2 top-[120px] z-40 md:top-4 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-800 shadow-lg ring-1 ring-amber-200"
    >
      {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
      <span>{message}</span>
    </div>
  );
}
