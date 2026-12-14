/**
 * Smooth fire risk surface for the map.
 *
 * The model scores one value per 0.5 degree grid cell. To draw it without hard square edges,
 * the colour between cell centres is blended with a bicubic (Catmull-Rom) curve that passes
 * exactly through every real cell score. No cell value is changed; the hover read-out and every
 * panel still show the exact model score of the cell. Cells inside India that have no score stay
 * empty (they fade out instead of being filled in).
 */
import { HEATMAP_CELL_DEG, RISK_RAMP } from "./risk";
import { inside, type Ring } from "./indiaOutline";

const LAT0 = 8.0;   // grid origin of the heatmap cell centres (see cellKey in risk.ts)
const LON0 = 68.1;
const STEP = HEATMAP_CELL_DEG;
const PAD = 3;      // empty cells kept around the data so the curve has neighbours at the edges

export interface RiskField {
  rows: number;
  cols: number;
  latMin: number;      // centre latitude of row 0
  lonMin: number;      // centre longitude of column 0
  value: Float32Array; // score per cell (real, or borrowed from neighbours just outside India), NaN = none
  show: Float32Array;  // 1 = draw this cell, 0 = leave it empty
}

export function buildRiskField(points: { lat: number; lon: number; risk: number }[], rings: Ring[] | null): RiskField | null {
  if (!points.length) return null;
  let iMin = Infinity, iMax = -Infinity, jMin = Infinity, jMax = -Infinity;
  const idx = points.map((p) => {
    const i = Math.round((p.lat - LAT0) / STEP), j = Math.round((p.lon - LON0) / STEP);
    iMin = Math.min(iMin, i); iMax = Math.max(iMax, i); jMin = Math.min(jMin, j); jMax = Math.max(jMax, j);
    return [i, j] as const;
  });
  const rows = iMax - iMin + 1 + 2 * PAD, cols = jMax - jMin + 1 + 2 * PAD;
  const latMin = LAT0 + (iMin - PAD) * STEP, lonMin = LON0 + (jMin - PAD) * STEP;
  const value = new Float32Array(rows * cols).fill(NaN);
  const show = new Float32Array(rows * cols);
  idx.forEach(([i, j], k) => {
    const c = (i - iMin + PAD) * cols + (j - jMin + PAD);
    value[c] = points[k].risk;
    show[c] = 1;
  });

  // Cells just outside India borrow their neighbours' average, only so the coast is drawn to the
  // outline (the layer is clipped to India). Unscored cells inside India get a value for the curve
  // but stay hidden.
  for (let pass = 0; pass < PAD; pass++) {
    const prev = value.slice();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c;
        if (!Number.isNaN(prev[k])) continue;
        let sum = 0, n = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          const v = prev[rr * cols + cc];
          if (!Number.isNaN(v)) { sum += v; n++; }
        }
        if (!n) continue;
        value[k] = sum / n;
        const inIndia = rings ? rings.some((ring) => inside(lonMin + c * STEP, latMin + r * STEP, ring)) : false;
        show[k] = inIndia ? 0 : 1;
      }
    }
  }
  return { rows, cols, latMin, lonMin, value, show };
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** Smoothly squeezes values past [lo, hi] into a band of width `room` (no kink, unlike a hard clamp). */
function softClamp(v: number, lo: number, hi: number, room: number) {
  if (v > hi) return hi + room * Math.tanh((v - hi) / room);
  if (v < lo) return lo - room * Math.tanh((lo - v) / room);
  return v;
}

/** Blended score and visibility (0-1) at a point, or null outside the grid. */
export function sampleRiskField(f: RiskField, lat: number, lon: number): { risk: number; show: number } | null {
  const fy = (lat - f.latMin) / STEP, fx = (lon - f.lonMin) / STEP;
  const r = Math.floor(fy), c = Math.floor(fx);
  if (r < 1 || c < 1 || r >= f.rows - 2 || c >= f.cols - 2) return null;
  const ty = fy - r, tx = fx - c;
  const { value: v, show: s, cols } = f;
  const k = r * cols + c;

  const show = (s[k] * (1 - tx) + s[k + 1] * tx) * (1 - ty) + (s[k + cols] * (1 - tx) + s[k + cols + 1] * tx) * ty;
  if (show <= 0.001) return null;

  const a = v[k], b = v[k + 1], d = v[k + cols], e = v[k + cols + 1];
  let lo = Infinity, hi = -Infinity;
  for (const x of [a, b, d, e]) if (!Number.isNaN(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  if (lo === Infinity) return null;

  let risk = NaN;
  const rowsVals: number[] = [];
  for (let dr = -1; dr <= 2 && rowsVals.length === dr + 1; dr++) {
    const base = (r + dr) * cols + c;
    const p0 = v[base - 1], p1 = v[base], p2 = v[base + 1], p3 = v[base + 2];
    if (Number.isNaN(p0) || Number.isNaN(p1) || Number.isNaN(p2) || Number.isNaN(p3)) break;
    rowsVals.push(catmullRom(p0, p1, p2, p3, tx));
  }
  if (rowsVals.length === 4) {
    // The curve may swing a little past a peak cell between centres; it is held within a quarter
    // of the local spread (a hard clamp would leave visible creases along the cell edges).
    const spread = hi - lo;
    const raw = catmullRom(rowsVals[0], rowsVals[1], rowsVals[2], rowsVals[3], ty);
    risk = softClamp(raw, lo, hi, 0.25 * spread + 1);
  } else {
    // Near missing cells: plain weighted average of the scored corners.
    let sum = 0, w = 0;
    const add = (x: number, wt: number) => { if (!Number.isNaN(x)) { sum += x * wt; w += wt; } };
    add(a, (1 - tx) * (1 - ty)); add(b, tx * (1 - ty)); add(d, (1 - tx) * ty); add(e, tx * ty);
    risk = sum / w;
  }
  return { risk: Math.min(100, Math.max(0, risk)), show: Math.min(1, show) };
}

// ---- Colour ramp (blended in the OKLab colour space, so mixes stay clean instead of muddy) ----

function srgbToLinear(c: number) { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function linearToSrgb(c: number) { const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(Math.min(1, Math.max(0, v)) * 255); }

function hexToOklab(hex: string): [number, number, number] {
  const r = srgbToLinear(parseInt(hex.slice(1, 3), 16)), g = srgbToLinear(parseInt(hex.slice(3, 5), 16)), b = srgbToLinear(parseInt(hex.slice(5, 7), 16));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function oklabToRgb([L, A, B]: [number, number, number]): [number, number, number] {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Colour table: entry k holds RGBA for score k/4 (0-100 in quarter steps). */
export const RISK_LUT: Uint8ClampedArray = (() => {
  const stops = RISK_RAMP.map((s) => ({ ...s, lab: hexToOklab(s.color) }));
  const lut = new Uint8ClampedArray(401 * 4);
  for (let k = 0; k <= 400; k++) {
    const v = k / 4;
    let i = 0;
    while (i < stops.length - 1 && v > stops[i + 1].at) i++;
    const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)];
    const t = b.at === a.at ? 0 : Math.min(1, Math.max(0, (v - a.at) / (b.at - a.at)));
    const lab: [number, number, number] = [0, 1, 2].map((n) => a.lab[n] + (b.lab[n] - a.lab[n]) * t) as [number, number, number];
    const [r, g, bl] = oklabToRgb(lab);
    lut.set([r, g, bl, Math.round((a.alpha + (b.alpha - a.alpha) * t) * 255)], k * 4);
  }
  return lut;
})();
