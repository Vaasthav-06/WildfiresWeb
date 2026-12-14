/**
 * Leaflet layer that paints the smooth fire risk surface (lib/riskField.ts) into map tiles,
 * clipped to the mainland India outline. Tiles are drawn in the browser for the zoom level in
 * view, so the surface and the coastline stay sharp at every zoom.
 */
import L from "leaflet";
import { RISK_LUT, sampleRiskField, type RiskField } from "@/lib/riskField";
import type { Ring } from "@/lib/indiaOutline";

const SAMPLES = 128; // risk samples per tile side; the surface is smooth, so the tile scales them up

export interface RiskLayer extends L.GridLayer {
  setData(field: RiskField | null, rings: Ring[] | null): void;
}

function worldY(lat: number, size: number) {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
}

export function createRiskLayer(options: L.GridLayerOptions): RiskLayer {
  let field: RiskField | null = null;
  let rings: Ring[] | null = null;
  const projected = new Map<number, Float64Array[]>(); // outline in world pixels, per zoom

  function ringsAt(z: number): Float64Array[] {
    let p = projected.get(z);
    if (p) return p;
    const size = 256 * 2 ** z;
    p = (rings ?? []).map((ring) => {
      const out = new Float64Array(ring.length * 2);
      ring.forEach(([lon, lat], i) => { out[2 * i] = ((lon + 180) / 360) * size; out[2 * i + 1] = worldY(lat, size); });
      return out;
    });
    projected.set(z, p);
    return p;
  }

  const Layer = L.GridLayer.extend({
    createTile(this: L.GridLayer, coords: L.Coords) {
      const tile = this.getTileSize();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const canvas = document.createElement("canvas");
      canvas.width = tile.x * dpr;
      canvas.height = tile.y * dpr;
      if (!field) return canvas;

      const size = 256 * 2 ** coords.z;
      const x0 = coords.x * tile.x, y0 = coords.y * tile.y;

      // 1. Risk colours on a small grid.
      const small = document.createElement("canvas");
      small.width = small.height = SAMPLES;
      const sctx = small.getContext("2d")!;
      const img = sctx.createImageData(SAMPLES, SAMPLES);
      const lons = new Float64Array(SAMPLES);
      for (let i = 0; i < SAMPLES; i++) lons[i] = ((x0 + ((i + 0.5) * tile.x) / SAMPLES) / size) * 360 - 180;
      let any = false;
      for (let r = 0; r < SAMPLES; r++) {
        const y = y0 + ((r + 0.5) * tile.y) / SAMPLES;
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI;
        for (let c = 0; c < SAMPLES; c++) {
          const s = sampleRiskField(field, lat, lons[c]);
          if (!s) continue;
          const k = Math.round(Math.min(100, Math.max(0, s.risk)) * 4) * 4;
          const o = (r * SAMPLES + c) * 4;
          img.data[o] = RISK_LUT[k];
          img.data[o + 1] = RISK_LUT[k + 1];
          img.data[o + 2] = RISK_LUT[k + 2];
          img.data[o + 3] = RISK_LUT[k + 3] * s.show;
          any = true;
        }
      }
      if (!any) return canvas;
      sctx.putImageData(img, 0, 0);

      // 2. Scale up smoothly to the tile.
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(small, 0, 0, canvas.width, canvas.height);

      // 3. Keep only what lies inside India.
      if (rings) {
        ctx.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
        ctx.globalCompositeOperation = "destination-in";
        ctx.beginPath();
        for (const pts of ringsAt(coords.z)) {
          ctx.moveTo(pts[0], pts[1]);
          for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
          ctx.closePath();
        }
        ctx.fill("evenodd");
      }
      return canvas;
    },
  });

  const layer = new (Layer as unknown as new (o: L.GridLayerOptions) => RiskLayer)(options);
  layer.setData = (f, r) => {
    if (r !== rings) projected.clear();
    field = f;
    rings = r;
    layer.redraw();
  };
  return layer;
}
