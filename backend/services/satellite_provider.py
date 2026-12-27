"""
Satellite data from Sentinel-2 (Copernicus). Every number returned here is measured; there is no fallback.
"""

import json, os, logging, math, hashlib, threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from abc import ABC, abstractmethod

logger = logging.getLogger(__name__)


class SatelliteBudgetExceeded(Exception):
    """The server used its daily share of the Copernicus Sentinel Hub quota (SAT_DAILY_BUDGET)."""


class SatelliteServiceError(Exception):
    """Copernicus did not answer or refused the request. This does not mean "no clear images"."""


class SatelliteBusy(Exception):
    """Too many satellite measurements are running or waiting."""


class ZoneNotFound(Exception):
    pass


SERVICE_DOWN = "The Copernicus satellite service cannot be reached right now. Please try again in a few minutes."


def _http_error(status_code: int) -> SatelliteServiceError:
    if status_code in (402, 403, 429):
        return SatelliteServiceError("The Copernicus satellite service refused the request because its usage limit "
                                     "was reached. Please try again later.")
    return SatelliteServiceError(SERVICE_DOWN)


class _DailyBudget:
    """Counts Sentinel Hub calls per UTC day, and the estimated processing units per day and month (Copernicus gives
    10,000 units a month for free). Disk-cache hits are free. With `path` the units survive a restart."""

    def __init__(self, path: Path | None = None):
        self._day = None
        self._used = 0
        self._path = path
        self._units: dict[str, float] = {}  # day "2026-12-27" -> units
        self._read = False
        self._lock = threading.Lock()

    def _take_units(self, today: date, units: float) -> None:
        from backend import settings
        if self._path and not self._read:
            self._read = True
            try:
                self._units = {str(k): float(v) for k, v in json.loads(self._path.read_text("utf-8")).items()}
            except (OSError, ValueError, AttributeError):
                pass
        key = today.isoformat()
        self._units = {k: v for k, v in self._units.items() if k[:7] == key[:7]}
        day, month = self._units.get(key, 0.0) + units, sum(self._units.values()) + units
        if 0 < settings.SAT_DAILY_UNITS < day or 0 < settings.SAT_MONTHLY_UNITS < month:
            raise SatelliteBudgetExceeded(
                "The free satellite allowance of this server is used up for now. Saved results are still available. "
                "Try a smaller area or a shorter period, or come back tomorrow.")
        self._units[key] = day
        if self._path:
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                self._path.write_text(json.dumps(self._units), "utf-8")
            except OSError as e:
                logger.warning(f"Could not save the satellite allowance: {e}")

    def take(self, n: int = 1, units: float = 0) -> None:
        from backend import settings
        today = datetime.now(timezone.utc).date()
        with self._lock:
            if self._day != today:
                self._day, self._used = today, 0
            if settings.SAT_DAILY_BUDGET > 0 and self._used + n > settings.SAT_DAILY_BUDGET:
                raise SatelliteBudgetExceeded(
                    "The daily limit of new satellite measurements on this server has been reached. "
                    "Saved results are still available; new measurements are possible again tomorrow (UTC).")
            if units:
                self._take_units(today, units)
            self._used += n

    def status(self) -> dict:
        from backend import settings
        with self._lock:
            used = self._used if self._day == datetime.now(timezone.utc).date() else 0
        return {"used_today": used, "daily_budget": settings.SAT_DAILY_BUDGET}


budget = _DailyBudget(Path(__file__).resolve().parents[2] / "data" / "cache" / "satellite_units.json")


def _units(width: float, height: float, start: date, end: date) -> float:
    """Estimated processing units: one per 512 x 512 pixels and image; Sentinel-2 passes about every 5 days."""
    return max(1.0, width * height / 262_144) * max(1.0, ((end - start).days + 1) / 5)


def _scan_slots() -> threading.BoundedSemaphore:
    """Shared limit on satellite measurements running at the same time (SAT_MAX_CONCURRENT_SCANS)."""
    global _SLOTS
    if _SLOTS is None:
        from backend import settings
        _SLOTS = threading.BoundedSemaphore(max(1, settings.SAT_MAX_CONCURRENT_SCANS))
    return _SLOTS


_SLOTS: threading.BoundedSemaphore | None = None
_MAX_WAITING = 6       # each waiting request holds a server thread, so only a few may queue
_waiting = 0
_waiting_lock = threading.Lock()


@contextmanager
def scan_slot(timeout: float = 60):
    """Hold one measurement slot. Raises SatelliteBusy when the queue is full or the wait is too long."""
    global _waiting
    slots = _scan_slots()
    if not slots.acquire(blocking=False):
        with _waiting_lock:
            if _waiting >= _MAX_WAITING:
                raise SatelliteBusy()
            _waiting += 1
        try:
            if not slots.acquire(timeout=timeout):
                raise SatelliteBusy()
        finally:
            with _waiting_lock:
                _waiting -= 1
    try:
        yield
    finally:
        slots.release()

NDVI_THRESHOLDS = {
    "dense": (0.6, 1.0),
    "moderate": (0.3, 0.6),
    "sparse": (0.1, 0.3),
    "bare": (-0.1, 0.1),
    "water": (-1.0, -0.1),
}

CHANGE_THRESHOLDS = {
    "critical": 0.20,
    "significant": 0.10,
    "moderate": 0.05,
    "minor": 0.02,
}


# Only rows with this label are shown; older rows held estimated values.
DATA_SOURCE_PREFIX = "Sentinel-2 L2A"

# Months compared each year, as "start-end" (default October-December: after the monsoon,
# leaves still on, fewer clouds). Override with SENTINEL_SEASON_MONTHS, e.g. "11-12".
_SEASON_MONTHS = os.environ.get("SENTINEL_SEASON_MONTHS", "10-12")
DATA_SOURCE = f"{DATA_SOURCE_PREFIX} (median, months {_SEASON_MONTHS})"

# Per pixel: median NDVI of every clear image in the season (ORBIT mosaicking gives all
# images; cloud, cloud-shadow and cirrus pixels, SCL 3/8/9/10, are skipped). The zone value
# is then the median of these pixel values.
_SEASONAL_NDVI_EVALSCRIPT = """//VERSION=3
// "veg" is 1 where the season's median NDVI is above 0.4 (vegetated), so its mean is the vegetated share.
function setup() {
  return {
    input: [{bands: ["B04", "B08", "SCL", "dataMask"]}],
    output: [{id: "default", bands: 1, sampleType: "FLOAT32"}, {id: "veg", bands: 1, sampleType: "FLOAT32"},
             {id: "dataMask", bands: 1}],
    mosaicking: "ORBIT"
  };
}
function evaluatePixel(samples) {
  var v = [];
  for (var i = 0; i < samples.length; i++) {
    var s = samples[i];
    if (!s.dataMask || [3, 8, 9, 10].indexOf(s.SCL) >= 0) continue;
    var d = s.B08 + s.B04;
    if (d === 0) continue;
    v.push((s.B08 - s.B04) / d);
  }
  if (!v.length) return {default: [0], veg: [0], dataMask: [0]};
  v.sort(function (a, b) { return a - b; });
  var m = Math.floor(v.length / 2);
  var ndvi = v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  return {default: [ndvi], veg: [ndvi > 0.4 ? 1 : 0], dataMask: [1]};
}"""


def _season_window(year: int) -> tuple[datetime, datetime]:
    """Start (inclusive) and end (exclusive) of the comparison season in a year."""
    first, last = (int(x) for x in _SEASON_MONTHS.split("-"))
    start = datetime(year, first, 1, tzinfo=timezone.utc)
    end = datetime(year + 1, 1, 1, tzinfo=timezone.utc) if last == 12 else datetime(year, last + 1, 1, tzinfo=timezone.utc)
    return start, end


def season_dates(year: int) -> tuple[date, date]:
    """The default season of a year as (first day, last day), both inclusive."""
    start, end = _season_window(year)
    return start.date(), end.date() - timedelta(days=1)


# Sentinel-2A started sending images in late June 2015.
EARLIEST_DATE = date(2015, 6, 23)
MAX_PERIOD_DAYS = 366
CLOUD_FILTER_PCT = 30
_CACHE_DIR = Path(__file__).resolve().parents[2] / "data" / "cache" / "monitoring"
_CACHE_VERSION = "v1"
# Images of the last few days can still be added by ESA, so recent periods are not stored.
_SETTLED_DAYS = 7


def _cache_key(*parts) -> str:
    return hashlib.sha1("|".join(str(p) for p in (_CACHE_VERSION, *parts)).encode()).hexdigest()[:24]


def _is_settled(end: date) -> bool:
    return end <= datetime.now(timezone.utc).date() - timedelta(days=_SETTLED_DAYS)


def _cache_read(name: str):
    path = _CACHE_DIR / name
    if not path.exists():
        return None
    try:
        return path.read_bytes() if name.endswith(".png") else json.loads(path.read_text("utf-8"))
    except Exception:
        return None


def _cache_write(name: str, value) -> None:
    try:
        _CACHE_DIR.mkdir(parents=True, exist_ok=True)
        tmp = _CACHE_DIR / (name + ".tmp")
        if isinstance(value, bytes):
            tmp.write_bytes(value)
        else:
            tmp.write_text(json.dumps(value), "utf-8")
        tmp.replace(_CACHE_DIR / name)
    except Exception as e:
        logger.warning(f"monitoring cache write failed: {e}")


def validate_period(start: date, end: date, label: str) -> None:
    """Raise ValueError with a plain message if a period cannot be measured."""
    today = datetime.now(timezone.utc).date()
    if start > end:
        raise ValueError(f"{label}: the start date is after the end date.")
    if start < EARLIEST_DATE:
        raise ValueError(f"{label}: Sentinel-2 images start on {EARLIEST_DATE.isoformat()}. Pick a later date.")
    if end > today:
        raise ValueError(f"{label}: the end date is in the future. Pick a date up to {today.isoformat()}.")
    if (end - start).days + 1 > MAX_PERIOD_DAYS:
        raise ValueError(f"{label}: a period can be at most {MAX_PERIOD_DAYS} days long.")


def browser_link(geometry: dict, start: date, end: date) -> str:
    """Link that opens the same area and dates in the official Copernicus Browser (NDVI layer)."""
    lons, lats = zip(*_iter_coords(geometry["coordinates"]))
    lat, lon = (min(lats) + max(lats)) / 2, (min(lons) + max(lons)) / 2
    return ("https://browser.dataspace.copernicus.eu/?zoom=10"
            f"&lat={lat:.4f}&lng={lon:.4f}&themeId=DEFAULT-THEME&datasetId=S2_L2A_CDAS"
            f"&fromTime={start.isoformat()}T00%3A00%3A00.000Z&toTime={end.isoformat()}T23%3A59%3A59.999Z"
            "&layerId=3_NDVI")


# Same per-pixel median NDVI as the statistics, drawn with a colour scale (water and bare ground red,
# dense forest dark green). Pixels with no clear image in the period are transparent.
_NDVI_IMAGE_EVALSCRIPT = """//VERSION=3
function setup() {
  return {input: [{bands: ["B04", "B08", "SCL", "dataMask"]}], output: {bands: 4, sampleType: "UINT8"}, mosaicking: "ORBIT"};
}
var viz = new ColorRampVisualizer([[-0.2, 0xa50026], [0.0, 0xd73027], [0.2, 0xfdae61], [0.4, 0xfee08b],
                                   [0.5, 0xd9ef8b], [0.6, 0x91cf60], [0.7, 0x1a9850], [0.85, 0x006837]]);
function evaluatePixel(samples) {
  var v = [];
  for (var i = 0; i < samples.length; i++) {
    var s = samples[i];
    if (!s.dataMask || [3, 8, 9, 10].indexOf(s.SCL) >= 0) continue;
    var d = s.B08 + s.B04;
    if (d === 0) continue;
    v.push((s.B08 - s.B04) / d);
  }
  if (!v.length) return [0, 0, 0, 0];
  v.sort(function (a, b) { return a - b; });
  var m = Math.floor(v.length / 2);
  var c = viz.process(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
  return [c[0] * 255, c[1] * 255, c[2] * 255, 255];
}"""


def _iter_coords(coords):
    """Yield (lon, lat) pairs from nested GeoJSON coordinate lists."""
    if coords and isinstance(coords[0], (int, float)):
        yield coords[0], coords[1]
    else:
        for c in coords:
            yield from _iter_coords(c)


class SatelliteScanResult:
    def __init__(self):
        self.zone_id: int = 0
        self.zone_name: str = ""
        self.before_year: int = 0
        self.after_year: int = 0
        self.before_ndvi: float = 0.0
        self.after_ndvi: float = 0.0
        self.ndvi_change: float = 0.0
        self.change_pct: float = 0.0
        self.affected_area_ha: float = 0.0
        self.severity: str = "none"
        self.confidence: float | None = None
        self.change_type: str = "stable"
        self.detected_at: str = ""
        self.data_source: str = ""
        self.change_polygons: list = []
        self.summary: str = ""
        self.evidence: dict = {}

    def to_dict(self):
        return {
            "zone_id": self.zone_id, "zone_name": self.zone_name,
            "before_year": self.before_year, "after_year": self.after_year,
            "before_ndvi": round(self.before_ndvi, 4), "after_ndvi": round(self.after_ndvi, 4),
            "ndvi_change": round(self.ndvi_change, 4),
            "change_pct": round(self.change_pct, 1),
            "affected_area_ha": round(self.affected_area_ha, 1),
            "severity": self.severity, "confidence": None,
            "change_type": self.change_type, "detected_at": self.detected_at,
            "data_source": self.data_source,
            "change_polygons": self.change_polygons,
            "summary": self.summary,
            "evidence": self.evidence,
        }


class SatelliteProvider(ABC):
    @abstractmethod
    def get_source_name(self) -> str:
        pass

    @abstractmethod
    def analyze_zone(self, zone_id: int, before_year: int, after_year: int) -> SatelliteScanResult | None:
        pass

    @abstractmethod
    def is_available(self) -> bool:
        pass


class SentinelHubProvider(SatelliteProvider):
    TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
    STATS_URL = "https://sh.dataspace.copernicus.eu/api/v1/statistics"
    CATALOG_URL = "https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search"
    PROCESS_URL = "https://sh.dataspace.copernicus.eu/api/v1/process"

    def __init__(self):
        self.client_id = os.environ.get("SENTINEL_HUB_CLIENT_ID", "")
        self.client_secret = os.environ.get("SENTINEL_HUB_CLIENT_SECRET", "")
        self._token = None
        self._token_expiry = 0
        self._login_failed_until = 0.0  # after a failed login, do not try again for a few minutes
        self._token_lock = threading.Lock()

    def get_source_name(self):
        return "Sentinel-2 (ESA Copernicus CDSE)"

    def is_available(self):
        if not (self.client_id and self.client_secret):
            logger.info("Sentinel Hub: credentials not configured")
            return False
        return self._get_token() is not None

    def _get_token(self) -> str | None:
        with self._token_lock:  # several requests run at once; log in only once
            return self._get_token_locked()

    def _get_token_locked(self) -> str | None:
        import time
        now = time.time()
        if self._token and now < self._token_expiry - 60:
            return self._token
        if now < self._login_failed_until:
            return None

        try:
            import requests
            r = requests.post(
                self.TOKEN_URL,
                data={
                    "grant_type": "client_credentials",
                    "client_id": self.client_id,
                    "client_secret": self.client_secret,
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                timeout=15,
            )
            if r.status_code == 200:
                data = r.json()
                self._token = data["access_token"]
                self._token_expiry = now + data.get("expires_in", 3600)
                logger.info("Sentinel Hub (CDSE) authenticated successfully")
                return self._token
            logger.warning(f"Sentinel Hub auth failed: {r.status_code} — check SENTINEL_HUB_CLIENT_ID and SENTINEL_HUB_CLIENT_SECRET")
        except Exception as e:
            logger.warning(f"Sentinel Hub auth error: {type(e).__name__}")
        self._login_failed_until = now + 300
        return None

    def fetch_period_stats(self, geometry: dict, start: date, end: date) -> dict | None:
        """Measured NDVI statistics for one period (start and end dates both included). None means that
        no clear image exists; SatelliteServiceError means that the service did not answer.

        Per pixel: median NDVI of all clear images in the period. Returned: the median, 10th and
        90th percentiles and mean of those pixel values, the vegetated share (NDVI > 0.4) and
        how many pixels had at least one clear image.
        """
        name = f"stats_{_cache_key(json.dumps(geometry, sort_keys=True), start, end)}.json"
        if _is_settled(end) and (hit := _cache_read(name)) is not None:
            return hit
        token = self._get_token()
        if not token:
            raise SatelliteServiceError(SERVICE_DOWN)

        try:
            import requests
            end_excl = end + timedelta(days=1)
            time_range = {"from": f"{start.isoformat()}T00:00:00Z", "to": f"{end_excl.isoformat()}T00:00:00Z"}
            # The aggregation interval is exactly the period's length (in days) so the API keeps it whole.
            interval_days = (end_excl - start).days
            # Geometry is in EPSG:4326, so resx/resy are degrees. ~0.001 deg is about 100 m;
            # coarsen large zones so a request stays under 1,000 pixels per side.
            lons, lats = zip(*_iter_coords(geometry["coordinates"]))
            span = max(max(lons) - min(lons), max(lats) - min(lats))
            res = max(0.001, span / 1000)
            budget.take(units=_units((max(lons) - min(lons)) / res, (max(lats) - min(lats)) / res, start, end))
            body = {
                "input": {
                    "bounds": {"geometry": geometry},
                    "data": [
                        {
                            "type": "sentinel-2-l2a",
                            "dataFilter": {"timeRange": time_range, "maxCloudCoverage": CLOUD_FILTER_PCT},
                        }
                    ],
                },
                "aggregation": {
                    "timeRange": time_range,
                    "aggregationInterval": {"of": f"P{interval_days}D"},
                    "evalscript": _SEASONAL_NDVI_EVALSCRIPT,
                    "resx": res,
                    "resy": res,
                },
                "calculations": {"default": {"statistics": {"default": {"percentiles": {"k": [10, 50, 90]}}}}},
            }

            r = requests.post(
                self.STATS_URL,
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json=body,
                timeout=150,
            )
            if r.status_code != 200:
                logger.warning(f"Sentinel Hub stats failed for {start}..{end}: {r.status_code} {r.text[:200]}")
                raise _http_error(r.status_code)
            failed = False
            for interval in r.json().get("data", []):
                if interval.get("error"):
                    logger.warning(f"Sentinel Hub stats error for {start}..{end}: {interval['error']}")
                    failed = True
                    continue
                stats = interval.get("outputs", {}).get("default", {}).get("bands", {}).get("B0", {}).get("stats", {})
                pct = stats.get("percentiles", {})
                median = pct.get("50.0")
                veg = interval.get("outputs", {}).get("veg", {}).get("bands", {}).get("B0", {}).get("stats", {}).get("mean")
                if not all(isinstance(v, (int, float)) and not math.isnan(v) for v in (median, veg)):
                    continue
                samples, nodata = stats.get("sampleCount", 0), stats.get("noDataCount", 0)
                out = {
                    "median_ndvi": float(median),
                    "p10_ndvi": float(pct.get("10.0", float("nan"))),
                    "p90_ndvi": float(pct.get("90.0", float("nan"))),
                    "mean_ndvi": float(stats.get("mean", float("nan"))),
                    "vegetated_pct": float(veg) * 100,
                    "pixels_total": int(samples),
                    "pixels_clear": int(samples - nodata),
                    "pixel_size_m": round(res * 111_320),
                }
                if _is_settled(end):
                    _cache_write(name, out)
                return out
            if failed:
                raise SatelliteServiceError(SERVICE_DOWN)
            logger.warning(f"Sentinel Hub returned no NDVI for {start}..{end} (no clear images)")
            return None
        except (SatelliteServiceError, SatelliteBudgetExceeded):
            raise
        except Exception as e:
            logger.warning(f"Sentinel Hub API error: {type(e).__name__}: {e}")
            raise SatelliteServiceError(SERVICE_DOWN) from e

    def fetch_season_stats(self, geojson: str, year: int) -> tuple[float, float] | None:
        """(median NDVI, % of the area that is vegetated) for the default season of a year, or None."""
        s = self.fetch_period_stats(json.loads(geojson), *season_dates(year))
        return (s["median_ndvi"], s["vegetated_pct"]) if s else None

    def search_scenes(self, geometry: dict, start: date, end: date) -> list[dict] | None:
        """Every Sentinel-2 L2A image over the area in the period that passes the cloud filter used
        for the statistics (the images the statistics were built from), oldest first. None on error."""
        name = f"scenes_{_cache_key(json.dumps(geometry, sort_keys=True), start, end)}.json"
        if _is_settled(end) and (hit := _cache_read(name)) is not None:
            return hit
        token = self._get_token()
        if not token:
            return None
        budget.take()
        try:
            import requests
            body = {
                "collections": ["sentinel-2-l2a"],
                "datetime": f"{start.isoformat()}T00:00:00Z/{end.isoformat()}T23:59:59Z",
                "intersects": geometry,
                "limit": 100,
                "filter": f"eo:cloud_cover <= {CLOUD_FILTER_PCT}",
                "filter-lang": "cql2-text",
                "fields": {"include": ["id", "properties.datetime", "properties.eo:cloud_cover"], "exclude": []},
            }
            scenes = []
            for _ in range(20):  # 100 per page; a year over a large area can have a few hundred
                r = requests.post(self.CATALOG_URL, headers={"Authorization": f"Bearer {token}"}, json=body, timeout=60)
                if r.status_code != 200:
                    logger.warning(f"Sentinel Hub catalog failed: {r.status_code} {r.text[:200]}")
                    return None
                data = r.json()
                for f in data.get("features", []):
                    p = f.get("properties", {})
                    scenes.append({"id": f.get("id", "").removesuffix(".SAFE"), "datetime": p.get("datetime"),
                                   "cloud_pct": p.get("eo:cloud_cover")})
                nxt = data.get("context", {}).get("next")
                if not nxt:
                    break
                body["next"] = nxt
            scenes.sort(key=lambda s: s["datetime"] or "")
            if _is_settled(end):
                _cache_write(name, scenes)
            return scenes
        except Exception as e:
            logger.warning(f"Sentinel Hub catalog error: {e}")
            return None

    def ndvi_image(self, geometry: dict, start: date, end: date) -> bytes | None:
        """PNG picture of the per-pixel median NDVI in the period, clipped to the area.
        Raises SatelliteServiceError when the service does not answer."""
        name = f"img640_{_cache_key(json.dumps(geometry, sort_keys=True), start, end)}.png"
        if _is_settled(end) and (hit := _cache_read(name)) is not None:
            return hit
        token = self._get_token()
        if not token:
            raise SatelliteServiceError(SERVICE_DOWN)
        try:
            import requests
            end_excl = end + timedelta(days=1)
            # Keep the true shape: the longer side is 640 pixels (a degree of longitude is shorter than one of latitude).
            lons, lats = zip(*_iter_coords(geometry["coordinates"]))
            w_m = (max(lons) - min(lons)) * math.cos(math.radians((min(lats) + max(lats)) / 2))
            h_m = max(lats) - min(lats)
            scale = 640 / max(w_m, h_m)
            width, height = max(16, round(w_m * scale)), max(16, round(h_m * scale))
            body = {
                "input": {
                    "bounds": {"geometry": geometry},
                    "data": [{"type": "sentinel-2-l2a", "dataFilter": {
                        "timeRange": {"from": f"{start.isoformat()}T00:00:00Z", "to": f"{end_excl.isoformat()}T00:00:00Z"},
                        "maxCloudCoverage": CLOUD_FILTER_PCT}}],
                },
                "output": {"width": width, "height": height, "responses": [{"identifier": "default", "format": {"type": "image/png"}}]},
                "evalscript": _NDVI_IMAGE_EVALSCRIPT,
            }
            with scan_slot():  # shared with the scans, so pictures cannot flood the service either
                budget.take(units=_units(width, height, start, end))  # only once it is really this picture's turn
                r = requests.post(self.PROCESS_URL, headers={"Authorization": f"Bearer {token}", "Accept": "image/png"},
                                  json=body, timeout=150)
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/png"):
                if _is_settled(end):
                    _cache_write(name, r.content)
                return r.content
            logger.warning(f"Sentinel Hub image failed: {r.status_code} {r.text[:200]}")
            raise _http_error(r.status_code)
        except (SatelliteServiceError, SatelliteBusy, SatelliteBudgetExceeded):
            raise
        except Exception as e:
            logger.warning(f"Sentinel Hub image error: {type(e).__name__}: {e}")
            raise SatelliteServiceError(SERVICE_DOWN) from e

    def analyze_periods(self, zone_id: int, before: tuple[date, date], after: tuple[date, date],
                        data_source: str | None = None) -> SatelliteScanResult | None:
        """Compare two periods of one zone. The four requests (two statistics, two image lists) run at once.
        None means that one period has no clear image. Raises ZoneNotFound, DatabaseUnavailable or
        SatelliteServiceError for everything else that can go wrong."""
        from backend.services.database import query_strict

        rows = query_strict("SELECT name, ST_AsGeoJSON(geom) as geojson, area_ha FROM zones WHERE id = %s AND geom IS NOT NULL", (zone_id,))
        if not rows:
            raise ZoneNotFound()
        zone_name, area_ha = rows[0]["name"], rows[0]["area_ha"]
        geometry = json.loads(rows[0]["geojson"])

        with ThreadPoolExecutor(max_workers=4) as pool:
            f_before = pool.submit(self.fetch_period_stats, geometry, *before)
            f_after = pool.submit(self.fetch_period_stats, geometry, *after)
            f_sb = pool.submit(self.search_scenes, geometry, *before)
            f_sa = pool.submit(self.search_scenes, geometry, *after)
            b, a, scenes_b, scenes_a = f_before.result(), f_after.result(), f_sb.result(), f_sa.result()
        if b is None or a is None:
            return None

        change = a["median_ndvi"] - b["median_ndvi"]
        cover_loss = b["vegetated_pct"] - a["vegetated_pct"]
        severity = next((sev for sev, t in CHANGE_THRESHOLDS.items() if abs(change) >= t), "none")
        same_season = _same_season(before, after)

        lons, lats = zip(*_iter_coords(geometry["coordinates"]))
        cos_lat = math.cos(math.radians((min(lats) + max(lats)) / 2))

        def _period(p, s, scenes):
            # Pixels outside the boundary count as "no data", so compare the measured pixels' ground
            # area with the zone's area: about 100% means every part of the zone had a clear image.
            px_ha = (s["pixel_size_m"] ** 2) * cos_lat / 10_000
            measured = min(100.0, s["pixels_clear"] * px_ha / area_ha * 100) if area_ha else None
            return {
                "start": p[0].isoformat(), "end": p[1].isoformat(), **s,
                "measured_area_pct": round(measured, 1) if measured is not None else None,
                "scene_count": len(scenes) if scenes is not None else None,
                "image_dates": len({(x["datetime"] or "")[:10] for x in scenes}) if scenes is not None else None,
                "scenes": scenes or [],
                "browser_url": browser_link(geometry, *p),
            }

        result = SatelliteScanResult()
        result.zone_id = zone_id
        result.zone_name = zone_name
        result.before_year = before[0].year
        result.after_year = after[0].year
        result.before_ndvi, result.after_ndvi = b["median_ndvi"], a["median_ndvi"]
        result.ndvi_change = change
        result.change_pct = change * 100
        result.affected_area_ha = max(0.0, cover_loss) / 100 * (area_ha or 0)  # vegetated area lost
        result.severity = severity
        result.change_type = "declining" if change < -0.02 else "improving" if change > 0.02 else "stable"
        result.detected_at = datetime.now(timezone.utc).isoformat()
        result.data_source = data_source or (
            f"{DATA_SOURCE_PREFIX} (median, {before[0]}..{before[1]} vs {after[0]}..{after[1]})")
        result.summary = _build_summary(zone_name, change, cover_loss, severity,
                                        _label(*before), _label(*after))
        result.evidence = {
            "satellite": "Sentinel-2 Level-2A (surface reflectance), ESA Copernicus",
            "service": "Copernicus Data Space Ecosystem, Sentinel Hub Statistical, Catalog and Process APIs",
            "ndvi_formula": "NDVI = (B08 - B04) / (B08 + B04)",
            "method": ("For every pixel, the median NDVI of all clear images in the period. Cloud, cloud shadow and "
                       "cirrus pixels (scene classes 3, 8, 9, 10) are skipped. The area value is the median of these pixels."),
            "cloud_filter_pct": CLOUD_FILTER_PCT,
            "vegetated_threshold": 0.4,
            "zone_area_ha": area_ha,
            "same_season": same_season,
            "before": _period(before, b, scenes_b),
            "after": _period(after, a, scenes_a),
        }
        return result

    def analyze_zone(self, zone_id: int, before_year: int = 2019, after_year: int = 2025) -> SatelliteScanResult | None:
        """Compare the default season of two years."""
        return self.analyze_periods(zone_id, season_dates(before_year), season_dates(after_year), data_source=DATA_SOURCE)


def _same_season(a: tuple[date, date], b: tuple[date, date]) -> bool:
    """True when both periods cover about the same days of the year: each end within 15 days, and about as long."""
    def apart(x: date, y: date) -> int:
        d = abs(x.timetuple().tm_yday - y.timetuple().tm_yday)
        return min(d, 365 - d)
    return (apart(a[0], b[0]) <= 15 and apart(a[1], b[1]) <= 15
            and abs((a[1] - a[0]).days - (b[1] - b[0]).days) <= 31)


def _label(start: date, end: date) -> str:
    return f"{start:%d %b %Y} - {end:%d %b %Y}"


def _build_summary(name, change, cover_loss, severity, before_label, after_label):
    return (f"{severity.upper() if severity != 'none' else 'STABLE'}: {name} median NDVI changed by {change:+.3f} "
            f"from {before_label} to {after_label}; vegetated share changed by {-cover_loss:+.1f} points.")


_provider: SentinelHubProvider | None = None
_provider_lock = threading.Lock()


def get_provider() -> SentinelHubProvider:
    """One shared provider, so the login token is reused instead of fetched on every request."""
    global _provider
    with _provider_lock:
        if _provider is None:
            _provider = SentinelHubProvider()
        return _provider
