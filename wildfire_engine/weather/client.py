import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import requests
from ..config import config

logger = logging.getLogger(__name__)


class WeatherUnavailable(Exception):
    """No weather data. Callers must show "not available" - never substitute made-up values."""


def model_weather_time(now: datetime | None = None) -> datetime:
    """The hour the model needs: 12:00 UTC (5:30 PM in India) on the day before.

    The model was trained only on that hour. Midday readings are hotter and drier and night readings cooler,
    so feeding it "now" made the whole map rise and fall during the day. The browser works out the same hour
    in frontend/src/lib/liveWeather.ts."""
    today = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    return today - timedelta(hours=12)


def _parse_hour(location: dict, hour: datetime) -> dict | None:
    """The readings of one location at `hour`, or None when any of them is missing."""
    hourly = location.get("hourly") or {}
    try:
        i = (hourly.get("time") or []).index(f"{hour:%Y-%m-%dT%H:%M}")
        values = [hourly[k][i] for k in ("temperature_2m", "relative_humidity_2m", "wind_speed_10m")]
    except (ValueError, KeyError, IndexError):
        return None
    if any(v is None for v in values):
        return None
    return dict(zip(("temperature", "humidity", "wind"), values))


# After a failure, skip the API for a while instead of calling it again on every request.
# 429 = Open-Meteo's request limit (free tier, per location: about 600/minute, 5,000/hour, 10,000/day);
# calling again only keeps us blocked. This value is used for the hourly (or an unnamed) limit.
_COOLDOWN_RATE_LIMIT = int(os.environ.get("WEATHER_COOLDOWN_SECONDS", "900"))
_RETRY_PAUSE = 1.0
_MAX_AT_ONCE = 8  # single points; a slow weather service must not hold every thread of the server
_POINTS_PER_DAY = int(os.environ.get("WEATHER_POINTS_PER_DAY", "6000"))  # of 10,000 free ones; a map needs about 1,100
_COOLDOWN_NETWORK = 60  # timeouts / connection errors


class OpenMeteoClient:
    def __init__(self):
        self.base_url = config.open_meteo_base_url
        self.timeout = 10
        self._session = requests.Session()  # reuse connections
        self._blocked_until = 0.0
        self._block_lock = threading.Lock()
        self._slots = threading.BoundedSemaphore(_MAX_AT_ONCE)
        self._day, self._asked = None, 0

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
            logger.warning("Weather API request failed (%s)", status or type(exc).__name__)
            return
        with self._block_lock:
            self._blocked_until = max(self._blocked_until, time.monotonic() + seconds)
        logger.warning("Weather API unavailable (%s); no requests for %ss", status or type(exc).__name__, seconds)

    def _get(self, lat: str, lon: str, hour: datetime, timeout: float):
        params = {
            "latitude": lat,
            "longitude": lon,
            "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m",
            "start_hour": f"{hour:%Y-%m-%dT%H:%M}",
            "end_hour": f"{hour:%Y-%m-%dT%H:%M}",
            "timezone": "GMT",
            "wind_speed_unit": "ms",  # the model is trained on m/s; the API default is km/h
        }
        try:
            r = self._session.get(self.base_url, params=params, timeout=timeout)
            if r.status_code >= 500:  # a short fault on their side: one more try, then report it
                time.sleep(_RETRY_PAUSE)
                r = self._session.get(self.base_url, params=params, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except Exception as exc:
            self._note_failure(exc)
            raise WeatherUnavailable(str(exc)) from exc

    def fetch_point(self, lat: float, lon: float, hour: datetime | None = None) -> dict:
        """Readings at `hour` (default: the hour the model needs)."""
        hour = hour or model_weather_time()
        if self.is_blocked():
            raise WeatherUnavailable("weather API is rate-limited or unreachable")
        if not self._slots.acquire(timeout=2):
            raise WeatherUnavailable("too many weather requests are waiting")
        try:
            if self.is_blocked():  # it failed for the requests before this one
                raise WeatherUnavailable("weather API is rate-limited or unreachable")
            with self._block_lock:
                today = datetime.now(timezone.utc).date()
                if self._day != today:
                    self._day, self._asked = today, 0
                if self._asked >= _POINTS_PER_DAY:
                    raise WeatherUnavailable("the daily number of weather requests is used up")
                self._asked += 1
            weather = _parse_hour(self._get(lat, lon, hour, self.timeout), hour)
        finally:
            self._slots.release()
        if weather is None:
            logger.warning("Weather API answered without readings for %s", hour.isoformat())
            raise WeatherUnavailable("weather API returned no readings for that hour")
        return weather

    def fetch_batch(self, points: list[tuple[float, float]], hour: datetime | None = None) -> list[dict | None]:
        """One entry per point; None where there is no weather."""
        hour = hour or model_weather_time()
        if not points or self.is_blocked():
            return [None] * len(points)
        try:
            data = self._get(",".join(str(p[0]) for p in points), ",".join(str(p[1]) for p in points), hour, 15)
        except WeatherUnavailable:
            return [None] * len(points)
        locations = data if isinstance(data, list) else [data]
        results = [_parse_hour(loc, hour) for loc in locations]
        return results + [None] * (len(points) - len(results))


weather_client = OpenMeteoClient()
