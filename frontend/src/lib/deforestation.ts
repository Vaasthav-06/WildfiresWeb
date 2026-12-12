/** Types and helpers for the Vegetation Trend (deforestation) page. Mirrors backend/routers/deforestation.py. */

export type Trend = "declining" | "stable" | "improving" | "insufficient";

export interface YearPoint {
  year: number;
  ndvi: number;
  vegetated_pct: number | null;
  p10_ndvi?: number | null;
  p90_ndvi?: number | null;
  clear_pct?: number | null;
}

export interface TrendSummary {
  first_year: number;
  last_year: number;
  years_measured: number;
  missing_years: number[];
  first_ndvi: number;
  last_ndvi: number;
  ndvi_change: number;
  slope_per_year: number;
  fitted_change: number;
  vegetated_change: number | null;
  trend: Trend;
}

export interface Method {
  satellite: string;
  index: string;
  season: string;
  per_pixel: string;
  per_area: string;
  vegetated_threshold: number;
  cloud_filter_pct: number;
  trend_rule: string;
  trend_threshold: number;
  source: string;
}

export interface Zone {
  id: number;
  name: string;
  state: string | null;
  area_ha: number | null;
  official_boundary: boolean;
  boundary_source: string | null;
  geometry: GeoJSON.Geometry;
  browser_url: string;
  yearly: YearPoint[];
  summary: TrendSummary;
}

export interface ZonesResponse {
  method: Method;
  zones: Zone[];
}

export interface Bounds { south: number; west: number; north: number; east: number }

export interface AreaResult {
  bounds: Bounds;
  area_km2: number;
  pixel_size_m: number;
  overlapping_zones: string[];
  yearly: YearPoint[];
  missing_years: number[];
  summary: TrendSummary;
  browser_url: string;
  method: Method;
}

export const TREND_STYLE: Record<Trend, { label: string; color: string; badge: string }> = {
  declining: { label: "Declining", color: "#DC2626", badge: "bg-red-50 text-red-700 ring-red-200" },
  stable: { label: "Stable", color: "#D97706", badge: "bg-amber-50 text-amber-700 ring-amber-200" },
  improving: { label: "Improving", color: "#16A34A", badge: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  insufficient: { label: "Too few years", color: "#64748B", badge: "bg-slate-100 text-slate-600 ring-slate-200" },
};

export const fmtNdvi = (v: number) => v.toFixed(3);
export const fmtSigned = (v: number, digits = 3) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(digits)}`;
export const fmtPctChange = (change: number, base: number) =>
  base ? `${change > 0 ? "+" : change < 0 ? "−" : "±"}${Math.abs((change / base) * 100).toFixed(1)}%` : "—";
export const fmtArea = (ha: number) => (ha >= 100 ? `${Math.round(ha / 100).toLocaleString("en-IN")} km²` : `${Math.round(ha)} ha`);
