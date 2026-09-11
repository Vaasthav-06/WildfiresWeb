export interface RegionConfig {
  id: string;
  name: string;
  center: [number, number];
  zoom: number;
  /** If true, this region uses the multi-year Kukrail-style encroachment
   *  screening pipeline (NDVI + NDBI + Dynamic World, 2021–2026) in
   *  addition to the bi-temporal RF change classification. */
  multiYearScreening?: boolean;
  /** Human-readable state / administrative location label. */
  state?: string;
  /** Short ecological / threat description shown in the region selector. */
  description?: string;
}

export const REGIONS: RegionConfig[] = [
  {
    id: "laisong",
    name: "Laisong Reserved Forest",
    center: [25.852, 92.912],
    zoom: 13,
    state: "Assam",
    description: "NE biodiversity hotspot · shifting cultivation pressure",
  },
  {
    id: "corbett",
    name: "Jim Corbett National Park",
    center: [29.452, 79.213],
    zoom: 12,
    state: "Uttarakhand",
    description: "Himalayan sal wilderness · fire-prone buffer zones",
  },
  {
    id: "jyotikuchi",
    name: "Jyotikuchi Forest Reserve",
    center: [26.155, 91.72],
    zoom: 13,
    state: "Assam",
    description: "Semi-urban hill reserve · anthropogenic fragmentation",
  },
  {
    id: "similipal",
    name: "Similipal National Park",
    center: [21.75, 86.25],
    zoom: 11,
    state: "Odisha",
    description: "Eastern Ghats moist deciduous · large-scale burn history",
  },
  {
    id: "kukrail",
    name: "Kukrail Reserve Forest",
    center: [26.905, 80.982],
    zoom: 13,
    state: "Uttar Pradesh",
    description: "Peri-urban Lucknow · high built-up encroachment pressure",
    multiYearScreening: true,
  },
];
