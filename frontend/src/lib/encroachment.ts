/** Types and helpers for the Encroachment page. Mirrors backend/routers/encroachment.py. */

export type IndexKey = "ndvi" | "evi" | "nbr" | "ndmi" | "bsi";
export type ChangeKey = "degradation" | "clearing" | "agriculture" | "built" | "burn" | "regrowth" | "water";
export type Confidence = "high" | "medium" | "low";

export interface YearInfo { year: number; period: string; complete_year: boolean; exported: string }

export interface Region {
  id: string;
  name: string;
  state: string | null;
  official_boundary: boolean;
  boundary_source: string | null;
  area_ha: number;
  bbox: [number, number, number, number];
  years: YearInfo[];
}

type Stops = [number, string][];
export interface Legend {
  tile_version: string;
  index: Record<IndexKey, { min: number; max: number; stops: Stops }>;
  delta: { range: number; floor: number; stops: Stops };
  land_cover: { class: string; color: string }[];
  change: { key: ChangeKey; label: string; color: string }[];
}

export interface Method {
  imagery: string;
  composite: string;
  indices: Record<IndexKey, string>;
  land_cover: string;
  change_rules: string[];
  signal_agreement: string;
  min_patch_ha: number;
  ring_m: number;
  limits: string;
}

export interface RegionsResponse { regions: Region[]; legend: Legend; method: Method }

export interface PatchProps {
  id: string;
  class: ChangeKey;
  label: string;
  color: string;
  is_loss: boolean;
  area_ha: number;
  pixels: number;
  lat: number;
  lon: number;
  zone: "inside" | "ring";
  inside_pct: number;
  agreement: number;
  confidence: Confidence | null;
  ndvi_before: number;
  ndvi_after: number;
  d_ndvi: number;
  d_nbr: number;
  d_bsi: number;
  lc_before: string;
  lc_after: string;
}
export interface Patch { type: "Feature"; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon; properties: PatchProps }

export interface ClassStat {
  key: ChangeKey;
  label: string;
  color: string;
  is_loss: boolean;
  pixel_area_inside_ha: number;
  pixel_area_ring_ha: number;
  patches_inside: number;
  patches_ring: number;
  patch_area_inside_ha: number;
  patch_area_ring_ha: number;
}

export interface Analysis {
  region: string;
  /** Changes whenever the data or method changes. */
  version: string;
  before: YearInfo;
  after: YearInfo;
  computed_at: string;
  compute_seconds: number;
  summary: {
    reserve_area_ha: number;
    imagery_coverage_pct: number | null;
    clear_pixels_pct: number | null;
    loss_inside_ha: number;
    loss_inside_pct: number | null;
    loss_ring_ha: number;
    loss_patches_inside: number;
    loss_patches_ring: number;
    high_confidence_patches: number;
    forest_before_ha: number;
    forest_after_ha: number;
  };
  classes: ClassStat[];
  land_cover: { class: string; color: string; before_ha: number; after_ha: number }[];
  transitions_ha: number[][];
  land_cover_classes: string[];
  index_medians: Record<IndexKey, { before: number | null; after: number | null }>;
  model: { type: string; training_labels: string; training_samples: Record<string, number> | null; oob_agreement: number | null };
  method: Method;
  features: { type: "FeatureCollection"; features: Patch[] };
}

export interface PointInfo {
  lat: number;
  lon: number;
  before: Record<IndexKey, number | null> | null;
  after: Record<IndexKey, number | null> | null;
  inside_reserve: boolean;
  lc_before?: string | null;
  lc_after?: string | null;
  change?: string | null;
}

export type Overlay =
  | { kind: "none" }
  | { kind: "index"; index: IndexKey; year: "before" | "after" }
  | { kind: "delta"; index: IndexKey }
  | { kind: "landcover"; year: "before" | "after" }
  | { kind: "change" };

export interface Filters {
  classes: ChangeKey[];
  zone: "all" | "inside" | "ring";
  confidence: "all" | "medium" | "high";
  minArea: number;
}
export const DEFAULT_FILTERS: Filters = {
  classes: ["degradation", "clearing", "agriculture", "built", "burn"],
  zone: "all",
  confidence: "all",
  minArea: 0.5,
};

export function applyFilters(patches: Patch[], f: Filters): Patch[] {
  const rank = { low: 0, medium: 1, high: 2 } as const;
  const need = f.confidence === "high" ? 2 : f.confidence === "medium" ? 1 : 0;
  return patches.filter(({ properties: p }) =>
    f.classes.includes(p.class) &&
    (f.zone === "all" || p.zone === f.zone) &&
    p.area_ha >= f.minArea &&
    (need === 0 || p.confidence === null || rank[p.confidence] >= need));
}

export const INDEX_LABEL: Record<IndexKey, { name: string; plain: string }> = {
  ndvi: { name: "NDVI", plain: "Greenness" },
  evi: { name: "EVI", plain: "Dense-canopy greenness" },
  nbr: { name: "NBR", plain: "Burn / disturbance" },
  ndmi: { name: "NDMI", plain: "Leaf moisture" },
  bsi: { name: "BSI", plain: "Bare soil" },
};

export const ha = (v: number) =>
  v >= 1000 ? `${(v / 100).toLocaleString("en-IN", { maximumFractionDigits: 1 })} km²` : `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ha`;
export const signed = (v: number, d = 3) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}`;
export const gradient = (stops: Stops) => `linear-gradient(to right, ${stops.map(([p, c]) => `${c} ${p * 100}%`).join(", ")})`;
