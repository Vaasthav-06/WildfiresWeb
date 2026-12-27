// Types and helpers for the GIS & Geo-fencing dashboard.
// Every value shown comes from: OpenStreetMap (boundaries, villages, roads, water, offices),
// NASA FIRMS (live and archived fire detections) and SRTM (elevation). Nothing is generated.

export type ZoneKind = "national_park" | "tiger_reserve" | "study_area";

export interface ZoneProps {
  id: string;
  region_id: string;
  kind: ZoneKind;
  kind_label: string;
  name: string;
  official: boolean;
  source: string;
  area_km2: number;
  perimeter_km: number;
}

export interface FenceRegion {
  id: string;
  name: string;
  state: string;
  official: boolean;
  boundary_source: string;
  elevation_m: [number, number];
  bbox: [number, number, number, number]; // west, south, east, north
  ring_km: number;
  ring_area_km2: number;
  zones: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, ZoneProps>;
  ring: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
}

export interface FencesResponse {
  ring_km: number;
  regions: FenceRegion[];
}

export type Confidence = "low" | "nominal" | "high";

export interface Detection {
  id: string;
  region_id: string;
  lat: number;
  lon: number;
  time_utc: string;
  source: string;
  satellite: string;
  instrument: string;
  confidence: Confidence;
  frp_mw: number | null;
  daynight: "day" | "night";
  pixel_km: number;
  status: "inside" | "ring";
  zones: ZoneKind[];
  distance_km: number;
}

export interface SourceStatus {
  id: string;
  label: string;
  ok: boolean;
  /** The feed answered but held no detection at all for 5 days: the satellite sent nothing. */
  no_data?: boolean;
  detections_india: number;
  error: string | null;
}

export interface RegionLive {
  region_id: string;
  inside: number;
  ring: number;
  high_confidence: number;
  max_frp_mw: number | null;
  latest_utc: string | null;
}

export interface FiresResponse {
  fetched_at: string;
  days: number;
  since_utc: string;
  ring_km: number;
  cache_minutes: number;
  sources: SourceStatus[];
  india_total: number;
  regions: RegionLive[];
  detections: Detection[];
}

export interface HistoryIndex {
  source: string;
  first_date: string;
  last_date: string;
  ring_km: number;
  regions: Record<string, { inside: number; ring: number; monthly: { inside: Record<string, number>; ring: Record<string, number> } }>;
}

/** [lat, lon, "YYYY-MM-DD", hhmm UTC, confidence l/n/h, frp MW, "i" inside | "r" ring] */
export type PastFire = [number, number, string, number, string, number, "i" | "r"];

export type OsmKind = "village" | "office" | "place" | "road" | "water";

export type LayerKey = "fences" | "ring" | "live" | "past" | OsmKind;

export const LAYERS: { key: LayerKey; label: string; color: string; group: "Monitoring" | "OpenStreetMap" }[] = [
  { key: "fences", label: "Geo-fence boundaries", color: "#16A34A", group: "Monitoring" },
  { key: "ring", label: "5 km watch ring", color: "#F59E0B", group: "Monitoring" },
  { key: "live", label: "Live fires (NASA FIRMS)", color: "#DC2626", group: "Monitoring" },
  { key: "past", label: "Past fires 2018–2025", color: "#FB923C", group: "Monitoring" },
  { key: "village", label: "Villages", color: "#7C3AED", group: "OpenStreetMap" },
  { key: "office", label: "Police & public offices", color: "#2563EB", group: "OpenStreetMap" },
  { key: "place", label: "Named places", color: "#DB2777", group: "OpenStreetMap" },
  { key: "road", label: "Roads", color: "#F8FAFC", group: "OpenStreetMap" },
  { key: "water", label: "Rivers & lakes", color: "#38BDF8", group: "OpenStreetMap" },
];

export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  fences: true, ring: true, live: true, past: false,
  village: true, office: true, place: true, road: true, water: true,
};

export const ZONE_COLORS: Record<ZoneKind, { line: string; fill: string }> = {
  national_park: { line: "#22C55E", fill: "#22C55E" },
  tiger_reserve: { line: "#A3E635", fill: "#A3E635" },
  study_area: { line: "#E2E8F0", fill: "#E2E8F0" },
};

export type Basemap = "satellite" | "streets" | "terrain";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
export const BASEMAPS: Record<Basemap, { label: string; layers: { url: string; opacity?: number }[]; attribution: string; dark: boolean }> = {
  satellite: {
    label: "Satellite",
    dark: true,
    layers: [
      { url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}` },
      { url: `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, opacity: 0.85 },
      { url: `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}` },
    ],
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
  },
  streets: {
    label: "Map",
    dark: false,
    layers: [{ url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}` }],
    attribution: "Map © Esri, HERE, Garmin, OpenStreetMap contributors",
  },
  terrain: {
    label: "Terrain",
    dark: false,
    layers: [{ url: `${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}` }],
    attribution: "Map © Esri, HERE, Garmin, USGS, OpenStreetMap contributors",
  },
};

export function osmKind(p: { layer_type?: string; category?: string }): OsmKind | null {
  switch (p.layer_type) {
    case "building": return "village";
    case "office": return "office";
    case "landmark": return "place";
    case "road": return "road";
    case "water": return "water";
    default: return null;
  }
}

/** Opens the exact point in Google Maps (only coordinates are sent). */
export function googleMapsUrl(lat: number, lon: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)}%2C${lon.toFixed(5)}`;
}

export const fmtCoord = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? "E" : "W"}`;

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
});
export const fmtIST = (iso: string) => `${IST.format(new Date(iso))} IST`;

export const ageMinutes = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 60000;

export function timeAgo(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const CONF_LABEL: Record<string, Confidence> = { l: "low", n: "nominal", h: "high" };

/** What the user clicked on the map or in a list. */
export type Selection =
  | { kind: "fire"; d: Detection }
  | { kind: "past"; p: PastFire; region: string }
  | { kind: "zone"; z: ZoneProps; lat: number; lon: number }
  | { kind: "osm"; osm: OsmKind; name: string; category?: string; lat: number; lon: number }
  | { kind: "point"; lat: number; lon: number };

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
