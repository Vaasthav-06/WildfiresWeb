"""Weather readings (of the hour the model needs) sent by the visitor's browser.

Open-Meteo limits requests per IP address, and a shared host (Render free tier) often has its limit
used up. The browser then fetches the readings itself and sends them with the request. Results made
from them are never cached, so one visitor's numbers are never shown to another.
"""
from fastapi import Query


def visitor_weather(
    temperature: float | None = Query(None, ge=-60, le=60),   # deg C
    humidity: float | None = Query(None, ge=0, le=100),       # %
    wind: float | None = Query(None, ge=0, le=120),           # m/s
) -> dict | None:
    if temperature is None or humidity is None or wind is None:
        return None
    return {"temperature": temperature, "humidity": humidity, "wind": wind}
