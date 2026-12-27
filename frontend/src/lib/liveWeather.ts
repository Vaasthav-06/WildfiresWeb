/** The hour the model needs: 12:00 UTC (5:30 PM in India) the day before, as in wildfire_engine/weather/client.py. */
export function modelWeatherHour(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 12));
  return d.toISOString().slice(0, 16);
}

/**
 * Calls a backend route that needs weather. If the server cannot get it (Open-Meteo limits
 * requests per IP, and the shared host often hits that limit), the browser asks Open-Meteo itself
 * and repeats the call with those readings.
 */
export async function fetchWithLiveWeather(url: string, lat: number, lon: number, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(url, { signal });
  if (res.status !== 503) return res;
  try {
    const hour = modelWeatherHour();
    const om = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        `&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m&wind_speed_unit=ms&timezone=GMT&start_hour=${hour}&end_hour=${hour}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!om.ok) return res;
    const h = (await om.json()).hourly ?? {};
    if (h.time?.[0] !== hour) return res;
    const values = [h.temperature_2m?.[0], h.relative_humidity_2m?.[0], h.wind_speed_10m?.[0]];
    if (values.some((v) => typeof v !== "number")) return res;
    const q = new URLSearchParams({ temperature: String(values[0]), humidity: String(values[1]), wind: String(values[2]) });
    return await fetch(`${url}${url.includes("?") ? "&" : "?"}${q}`, { signal });
  } catch {
    return res;
  }
}
