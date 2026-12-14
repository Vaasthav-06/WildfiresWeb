/**
 * Fire-risk bands for the model's risk score (0-100).
 * Must match RISK_TIERS / RISK_COLOURS in wildfire_engine/config/settings.py,
 * which the backend uses to colour the heatmap image.
 */
export interface RiskBand { key: string; label: string; labelHi: string; min: number; max: number; color: string }

export const RISK_BANDS: RiskBand[] = [
  { key: "very_low", label: "Very Low", labelHi: "बहुत कम", min: 0, max: 20, color: "#15803D" },
  { key: "low", label: "Low", labelHi: "कम", min: 20, max: 40, color: "#84CC16" },
  { key: "moderate", label: "Moderate", labelHi: "मध्यम", min: 40, max: 50, color: "#FACC15" },
  { key: "elevated", label: "Elevated", labelHi: "बढ़ा हुआ", min: 50, max: 60, color: "#F59E0B" },
  { key: "high", label: "High", labelHi: "उच्च", min: 60, max: 70, color: "#F97316" },
  { key: "very_high", label: "Very High", labelHi: "बहुत उच्च", min: 70, max: 80, color: "#EF4444" },
  { key: "severe", label: "Severe", labelHi: "गंभीर", min: 80, max: 90, color: "#B91C1C" },
  { key: "extreme", label: "Extreme", labelHi: "अत्यधिक", min: 90, max: 100, color: "#7E22CE" },
];

export function riskBand(risk: number): RiskBand {
  let band = RISK_BANDS[0];
  for (const b of RISK_BANDS) if (risk >= b.min) band = b;
  return band;
}

/** Heatmap image extent and grid step; must match backend/routers/tiles.py. */
export const HEATMAP_BOUNDS: [[number, number], [number, number]] = [[4.0, 64.0], [40.0, 100.0]];
export const HEATMAP_CELL_DEG = 0.5;

/** Key of the 0.5 degree heatmap cell that holds a point (cell centres sit on the 0.5 degree grid from 8.0 N, 68.1 E). */
export function cellKey(lat: number, lon: number): string {
  const c = (v: number, origin: number) => (Math.round((v - origin) / HEATMAP_CELL_DEG) * HEATMAP_CELL_DEG + origin).toFixed(1);
  return `${c(lat, 8.0)},${c(lon, 68.1)}`;
}
