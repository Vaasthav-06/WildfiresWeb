export interface RegionAnalysisResponse {
  region: string;
  region_name: string;
  state: string;
  area_sq_km: number;
  official_boundary?: boolean;
  coordinates: { lat: number; lon: number };
  risk: {
    label: string;
    probability: number;
  };
  model: {
    name: string;
    type: string;
    features: string[];
    feature_count: number;
  };
  weather: {
    temperature: number;
    humidity: number;
    wind: number;
    vpd: number;
    svp: number;
    /** Hour of the readings: 12:00 UTC the day before, the hour the model was trained on. */
    time?: string;
  };
  /** Fixed weather rules in plain words. Not the model's own reasoning. */
  feature_importance: Array<{
    feature: string;
    direction: "up" | "down" | "neutral";
    impact: "low" | "moderate" | "high";
    explanation: string;
  }>;
  explanation: string;
  last_updated: string;
}

export interface RegionData extends RegionAnalysisResponse {
  satellite_date?: string;
  last_weather_update?: string;
}
