/**
 * Calls a backend route that needs live weather. If the server cannot get it (Open-Meteo limits
 * requests per IP, and the shared host often hits that limit), the browser asks Open-Meteo itself
 * and repeats the call with those readings.
 */
export async function fetchWithLiveWeather(url: string, lat: number, lon: number, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(url, { signal });
  if (res.status !== 503) return res;
  try {
    const om = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        "&current=temperature_2m,relative_humidity_2m,wind_speed_10m&wind_speed_unit=ms",
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!om.ok) return res;
    const c = (await om.json()).current ?? {};
    const values = [c.temperature_2m, c.relative_humidity_2m, c.wind_speed_10m];
    if (values.some((v) => typeof v !== "number")) return res;
    const q = new URLSearchParams({ temperature: String(values[0]), humidity: String(values[1]), wind: String(values[2]) });
    return await fetch(`${url}${url.includes("?") ? "&" : "?"}${q}`, { signal });
  } catch {
    return res;
  }
}
