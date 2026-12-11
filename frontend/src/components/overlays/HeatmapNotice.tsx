"use client";

import { AlertTriangle } from "lucide-react";
import { useHeatmap } from "@/hooks/useHeatmap";

// Warns when the heatmap was not built from the model with live weather, so its values are estimates.
export default function HeatmapNotice() {
  const { data, isError } = useHeatmap();

  let message: string | null = null;
  if (isError) message = "Could not load the fire risk heatmap. Check that the server is running.";
  else if (data?.weather_degraded) message = "Live weather is unavailable, so heatmap risk values are estimates.";
  else if (data?.source === "pending") message = "The fire risk heatmap is still loading; showing a rough estimate for now.";
  else if (data?.source === "synthetic") message = "The prediction model is unavailable; the heatmap shows a rough estimate.";

  if (!message) return null;
  return (
    <div
      role="alert"
      className="absolute left-1/2 top-[68px] z-40 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-800 shadow-lg ring-1 ring-amber-200 lg:top-4"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
