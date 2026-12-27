// NEXT_PUBLIC_API_URL is fixed at build time.
//  - set to a URL (Vercel -> Render today): calls go there;
//  - set but empty (institute server behind Nginx): calls go to the same address as the page ("/api/...");
//  - not set: local development address.
const RAW_API_URL = process.env.NEXT_PUBLIC_API_URL;
const API_URL = RAW_API_URL !== undefined
  ? RAW_API_URL.trim().replace(/\/+$/, "")
  : (process.env.NODE_ENV === "production" ? "http://localhost:8000" : "http://127.0.0.1:8000");

export function api(path: string): string {
  return `${API_URL}${path}`;
}

export {
  API_URL as API_BASE,
};

/** South-west and north-east corners of mainland India, [lat, lon]. */
export const INDIA_VIEW: [[number, number], [number, number]] = [[7.5, 68], [35.7, 97.4]];
export const INDIA_CENTER: [number, number] = [
  Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_LON) || 78.5,
  Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_LAT) || 22.5,
];
export const INDIA_ZOOM = Number(process.env.NEXT_PUBLIC_MAP_DEFAULT_ZOOM) || 5.8;

export const PANEL = "bg-white/90 backdrop-blur-xl shadow-lg shadow-slate-200/50 ring-1 ring-slate-200/80 rounded-xl";

// Risk bands and colours live in lib/risk.ts.
