import { create } from "zustand";
import type { Reserve } from "@/hooks/useReserves";

interface AppState {
  viewState: { latitude: number; longitude: number; zoom: number };
  setViewState: (s: Partial<AppState["viewState"]>) => void;

  predictionMode: boolean;
  setPredictionMode: (m: boolean) => void;

  heatmapVisible: boolean;
  setHeatmapVisible: (v: boolean) => void;
  /** Background of the dashboard map: dark map for the fire risk colours, or real satellite photos. */
  baseMap: "risk" | "satellite";
  setBaseMap: (b: "risk" | "satellite") => void;
  /** Strength of the fire risk colours on the map (0.3-1). */
  heatmapOpacity: number;
  setHeatmapOpacity: (v: number) => void;
  firmsVisible: boolean;
  setFirmsVisible: (v: boolean) => void;

  selectedPoint: { lat: number; lon: number; featureName?: string; featureType?: string } | null;
  setSelectedPoint: (pt: { lat: number; lon: number; featureName?: string; featureType?: string } | null) => void;

  alertsVisible: boolean;
  setAlertsVisible: (v: boolean) => void;

  /** Reserve chosen on the dashboard; null = all of India. */
  activeReserve: Reserve | null;
  setActiveReserve: (r: Reserve | null) => void;
  /** Goes up with every choice, so choosing the same reserve again moves the map back to it. */
  reserveChoice: number;

  flyTo: { lat: number; lon: number; zoom: number } | null;
  setFlyTo: (p: { lat: number; lon: number; zoom: number } | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  viewState: { latitude: 22.5, longitude: 78.5, zoom: 5.8 },
  setViewState: (p) => set((s) => ({ viewState: { ...s.viewState, ...p } })),

  predictionMode: false,
  setPredictionMode: (m) => set({ predictionMode: m }),

  heatmapVisible: true,
  setHeatmapVisible: (v) => set({ heatmapVisible: v }),
  baseMap: "risk",
  // Satellite view shows the photos clearly (risk colours off); the fire risk view turns them back on.
  setBaseMap: (b) => set({ baseMap: b, heatmapVisible: b === "risk" }),
  heatmapOpacity: 0.9,
  setHeatmapOpacity: (v) => set({ heatmapOpacity: v }),
  firmsVisible: false,
  setFirmsVisible: (v) => set({ firmsVisible: v }),

  selectedPoint: null,
  setSelectedPoint: (p) => set({ selectedPoint: p }),

  alertsVisible: true,
  setAlertsVisible: (v) => set({ alertsVisible: v }),

  activeReserve: null,
  setActiveReserve: (r) => set((s) => ({ activeReserve: r, reserveChoice: s.reserveChoice + 1 })),
  reserveChoice: 0,

  flyTo: null,
  setFlyTo: (p) => set({ flyTo: p }),
}));
