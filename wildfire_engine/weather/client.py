import logging
import os
import threading
import time

import requests
from ..config import config

logger = logging.getLogger(__name__)


class WeatherUnavailable(Exception):
    """No live weather. Callers must show "not available" - never substitute made-up values."""


def _parse_current(current: dict) -> dict | None:
    """Live readings for one location, or None when any of them is missing."""
    values = [current.get(k) for k in ("temperature_2m", "relative_humidity_2m", "wind_speed_10m")]
    if any(v is None for v in values):
        return None
    return dict(zip(("temperature", "humidity", "wind"), values))

# After a failure, skip the API for a while instead of calling it again on every request.
# 429 = Open-Meteo's request limit (free tier, per location: about 600/minute, 5,000/hour, 10,000/day);
# calling again only keeps us blocked. This value is used for the hourly (or an unnamed) limit.
_COOLDOWN_RATE_LIMIT = int(os.environ.get("WEATHER_COOLDOWN_SECONDS", "900"))
_COOLDOWN_NETWORK = 60  # timeouts / connection errors


class OpenMeteoClient:
    def __init__(self):
        self.base_url = config.open_meteo_base_url
        self.timeout = 10
        self._session = requests.Session()  # reuse connections
        self._blocked_until = 0.0
        self._block_lock = threading.Lock()

    def is_blocked(self) -> bool:
        return time.monotonic() < self._blocked_until

    def _note_failure(self, exc: Exception) -> None:
        response = getattr(exc, "response", None)
        status = getattr(response, "status_code", None)
        if status == 429:
            # Open-Meteo says which limit was hit: "Minutely", "Hourly" or "Daily API request limit exceeded".
            reason = (getattr(response, "text", "") or "").lower()
            if "minutely" in reason:
                seconds = 65
            elif "daily" in reason:
                seconds = 3600
            else:
                seconds = _COOLDOWN_RATE_LIMIT
        elif isinstance(exc, (requests.Timeout, requests.ConnectionError)):
            seconds = _COOLDOWN_NETWORK
        else:
            return
        with self._block_lock:
            self._blocked_until = max(self._blocked_until, time.monotonic() + seconds)
        logger.warning("Weather API unavailable (%s); no requests for %ss", status or type(exc).__name__, seconds)

    def _get(self, lat: str, lon: str, timeout: float):
        params = {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m",
            "wind_speed_unit": "ms",  # the model is trained on m/s; the API default is km/h
        }
        try:
            r = self._session.get(self.base_url, params=params, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except Exception as exc:
            self._note_failure(exc)
            raise WeatherUnavailable(str(exc)) from exc

    def fetch_current(self, lat: float, lon: float) -> dict:
        if self.is_blocked():
            raise WeatherUnavailable("weather API is rate-limited or unreachable")
        weather = _parse_current(self._get(lat, lon, self.timeout).get("current", {}))
        if weather is None:
            raise WeatherUnavailable("weather API returned no current readings")
        return weather

    def fetch_batch(self, points: list[tuple[float, float]]) -> list[dict | None]:
        """One entry per point; None where there is no live weather."""
        if not points or self.is_blocked():
            return [None] * len(points)
        try:
            data = self._get(",".join(str(p[0]) for p in points), ",".join(str(p[1]) for p in points), 15)
        except WeatherUnavailable:
            return [None] * len(points)
        locations = data if isinstance(data, list) else [data]
        results = [_parse_current(loc.get("current", {})) for loc in locations]
        return results + [None] * (len(points) - len(results))


weather_client = OpenMeteoClient()
