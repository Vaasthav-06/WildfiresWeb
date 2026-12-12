// Names, areas, elevation and fire months come from regions.data.json, which is built from real
// sources by scripts/data/fetch_real_geodata.py (OpenStreetMap, SRTM, NASA FIRMS).
import data from "./regions.data.json";

export interface Region {
  id: string;
  name: string;
  state: string;
  description: string;
  center: { lat: number; lon: number };
  bounds: { lat_min: number; lat_max: number; lon_min: number; lon_max: number };
  area_sq_km: number;
  boundary_type: string;
  fire_season: string;
  elevation: string;
  thumbnail: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const REGIONS: Region[] = (["corbett", "similipal", "jyotikuchi", "laisong"] as const).map((id) => {
  const r = data[id];
  const [lon_min, lat_min, lon_max, lat_max] = r.bounds;
  return {
    id,
    name: r.name,
    state: r.state,
    description: `${r.source}. ${r.fires.detections} FIRMS fire detections inside it, ${r.fires.years}.`,
    center: { lat: (lat_min + lat_max) / 2, lon: (lon_min + lon_max) / 2 },
    bounds: { lat_min, lat_max, lon_min, lon_max },
    area_sq_km: r.area_sq_km,
    boundary_type: r.official_boundary ? "Official boundary" : "Approximate study area",
    fire_season: r.fires.peak_months.map((m) => MONTHS[m - 1]).join(", "),
    elevation: `${r.elevation_min_m} – ${r.elevation_max_m} m`,
    thumbnail: `/satellite/${id}.jpg`,
  };
});

export function getRegion(id: string): Region | undefined {
  return REGIONS.find((r) => r.id === id);
}
