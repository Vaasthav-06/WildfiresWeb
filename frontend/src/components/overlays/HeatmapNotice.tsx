"use client";

import { AlertTriangle } from "lucide-react";
import { useHeatmap } from "@/hooks/useHeatmap";

// Says why the heatmap is empty or incomplete. Nothing is estimated in its place.
export default function HeatmapNotice() {
  const { data, isError } = useHeatmap();

  let message: string | null = null;
  if (isError) message = "Could not load the fire risk heatmap. Check that the server is running.";
  else if (data?.source === "pending") message = "The fire risk heatmap is still being built.";
  else if (data?.source === "unavailable") message = "The heatmap is not available: no live weather right now.";
  else if (data?.missing_points) message = `${data.missing_points} map points have no live weather and are left blank.`;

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
