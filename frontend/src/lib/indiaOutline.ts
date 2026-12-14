/**
 * Mainland India outline (Natural Earth 1:10m, the research paper's study domain),
 * served from frontend/public. Used to clip the fire risk layer and to keep fire detections on land.
 */
export type Ring = [number, number][]; // [lon, lat] pairs
export interface OutlineGeoJSON { features: { geometry: { type: string; coordinates: unknown } }[] }

export const INDIA_OUTLINE_URL = "/india_ne10m_mainland.geojson";

/** Every ring of every polygon (outer rings and holes); fill them with the even-odd rule. */
export function allRings(gj: OutlineGeoJSON): Ring[] {
  const out: Ring[] = [];
  for (const { geometry: g } of gj.features) {
    const polys = g.type === "Polygon" ? [g.coordinates as Ring[]] : g.type === "MultiPolygon" ? (g.coordinates as Ring[][]) : [];
    for (const poly of polys) out.push(...poly);
  }
  return out;
}

export function outerRings(gj: OutlineGeoJSON): Ring[] {
  const out: Ring[] = [];
  for (const { geometry: g } of gj.features) {
    const polys = g.type === "Polygon" ? [g.coordinates as Ring[]] : g.type === "MultiPolygon" ? (g.coordinates as Ring[][]) : [];
    for (const poly of polys) out.push(poly[0]);
  }
  return out;
}

/** Point-in-ring test (ray casting); x = lon, y = lat. */
export function inside(px: number, py: number, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
