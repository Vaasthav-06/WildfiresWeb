import logging
import os
import threading
import time

import requests
from ..config import config

logger = logging.getLogger(__name__)

# Used only when the weather API fails; "degraded" lets callers warn the user.
_FALLBACK_WEATHER = {"temperature": 30, "humidity": 40, "wind": 5, "degraded": True}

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
        logger.warning("Weather API unavailable (%s); using fallback weather for %ss", status or type(exc).__name__, seconds)

    def fetch_current(self, lat: float, lon: float) -> dict:
        if self.is_blocked():
            return dict(_FALLBACK_WEATHER)
        params = {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m",
        }
        try:
            r = self._session.get(self.base_url, params=params, timeout=self.timeout)
            r.raise_for_status()
            data = r.json()
            current = data.get("current", {})
            return {
                "temperature": current.get("temperature_2m", 30),
                "humidity": current.get("relative_humidity_2m", 40),
                "wind": current.get("wind_speed_10m", 5),
            }
        except Exception as exc:
            self._note_failure(exc)
            return dict(_FALLBACK_WEATHER)

    def fetch_batch(self, points: list[tuple[float, float]]) -> list[dict]:
        if not points:
            return []
        if self.is_blocked():
            return [dict(_FALLBACK_WEATHER) for _ in points]

        lats = ",".join(str(p[0]) for p in points)
        lons = ",".join(str(p[1]) for p in points)

        params = {
            "latitude": lats,
            "longitude": lons,
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m",
        }
        try:
            r = self._session.get(self.base_url, params=params, timeout=15)
            r.raise_for_status()
            data = r.json()
        except Exception as exc:
            self._note_failure(exc)
            return [dict(_FALLBACK_WEATHER) for _ in points]

        locations = data if isinstance(data, list) else [data]
        results = []

        for i, loc in enumerate(locations):
            current = loc.get("current", {})
            results.append({
                "temperature": current.get("temperature_2m", 30),
                "humidity": current.get("relative_humidity_2m", 40),
                "wind": current.get("wind_speed_10m", 5),
            })

        return results


weather_client = OpenMeteoClient()
