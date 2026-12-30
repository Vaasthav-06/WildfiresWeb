import os
import time
import threading
import json
import logging
import requests
from pathlib import Path
from datetime import datetime, timezone
from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)

router = APIRouter(prefix="/api/v1", tags=["heatmap"])

_heatmap_cache: list[dict] = []
_cache_time: str = ""
_cache_epoch: float = 0.0  # time.time() of the cached heatmap
_cache_weather: str | None = None  # hour of the weather used; None for maps published before 27 Dec 2026
_cache_missing: int = 0  # grid points left out because they had no weather data
_refreshing: bool = False  # a refresh is running (the first one takes a few minutes, see predictor pacing)
_lock = threading.Lock()

MODEL_AVAILABLE = os.environ.get("HEATMAP_USE_MODEL", "1") != "0"
# Each refresh asks the weather API for ~1,100 places. Open-Meteo's free tier allows about 10,000 per day,
# so refreshing every 5 min got us blocked; every 3 h is ~8,800/day and leaves room for /predict clicks.
REFRESH_SECONDS = int(os.environ.get("HEATMAP_REFRESH_SECONDS", "10800"))
RETRY_SECONDS = int(os.environ.get("HEATMAP_RETRY_SECONDS", "900"))  # after an incomplete refresh
# A complete heatmap is kept over an incomplete newer one until it is this old; older ones are not shown.
MAX_STALE_SECONDS = int(os.environ.get("HEATMAP_MAX_STALE_SECONDS", "21600"))

# The map depends only on the day (weather of 12:00 UTC the day before), so it stays right for the whole day. The next
# one can be some hours late (GitHub delays scheduled jobs); the page always names the weather hour it was made from.
MAX_AGE_DAILY_SECONDS = int(os.environ.get("HEATMAP_MAX_AGE_DAILY_SECONDS", "108000"))  # 30 h

# Set on the deployed server: read the heatmap that .github/workflows/heatmap.yml publishes instead of
# asking Open-Meteo for the whole grid from a shared address (which ran out of the daily limit).
SNAPSHOT_URL = os.environ.get("HEATMAP_SNAPSHOT_URL", "")
SNAPSHOT_POLL_SECONDS = 600
if SNAPSHOT_URL:
    MAX_STALE_SECONDS = max(MAX_STALE_SECONDS, 43200)  # built every 6 h, and scheduled runs can be late
# Safety net for a server with its own address (0 = off): when the published map of the day has not arrived this many
# hours after midnight UTC (GitHub down, or its schedule switched off), the server builds the map itself.
SELF_BUILD_AFTER_HOURS = int(os.environ.get("HEATMAP_SELF_BUILD_AFTER_HOURS") or "0")
SELF_BUILD_RETRY_SECONDS = 6 * 3600  # one try asks for ~1,100 places; at most 3 a day stay within Open-Meteo's 10,000
_next_self_build = 0.0

# The last heatmap built from real weather is kept on disk, so a restart shows real data (with its time).
_CACHE_FILE = Path(__file__).resolve().parent.parent.parent / "data" / "cache" / "heatmap.json"


def _max_age(weather_time: str | None) -> int:
    return MAX_AGE_DAILY_SECONDS if weather_time else MAX_STALE_SECONDS


def _load_saved() -> None:
    global _heatmap_cache, _cache_time, _cache_epoch, _cache_missing, _cache_weather
    try:
        saved = json.loads(_CACHE_FILE.read_text())
        if time.time() - saved["epoch"] < _max_age(saved.get("weather_time")):
            _heatmap_cache, _cache_time = saved["points"], saved["generated_at"]
            _cache_epoch, _cache_missing, _cache_weather = saved["epoch"], saved["missing"], saved.get("weather_time")
    except (OSError, ValueError, KeyError):
        pass


_load_saved()

_INDIA_POLY = None
_GEOJSON_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "india_ne10m_mainland.geojson"


def _load_india():
    global _INDIA_POLY
    if _INDIA_POLY is not None:
        return _INDIA_POLY
    if not _GEOJSON_PATH.exists():
        return None
    from shapely.geometry import shape, Point
    with open(_GEOJSON_PATH, encoding="utf-8") as f:
        gj = json.load(f)
    polys = []
    for feat in gj.get("features", []):
        try:
            polys.append(shape(feat["geometry"]))
        except Exception:
            pass
    from shapely.prepared import prep
    _INDIA_POLY = [prep(p) for p in polys] if polys else None
    return _INDIA_POLY


def _is_on_land(lat: float, lon: float) -> bool:
    polys = _load_india()
    if polys is None:
        return True
    from shapely.geometry import Point
    pt = Point(lon, lat)
    return any(p.intersects(pt) for p in polys)  # inside or on boundary


def _filter_land_only(points: list[dict]) -> list[dict]:
    return [p for p in points if _is_on_land(p["lat"], p["lon"])]


def _save(saved: dict) -> None:
    """Keep the heatmap on disk, so a restart shows it even when the outside services are unreachable."""
    try:
        _CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = _CACHE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(saved))
        tmp.replace(_CACHE_FILE)
    except OSError as e:
        logger.warning(f"Could not save heatmap: {e}")


def _refresh_cache() -> bool:
    """Rebuild the heatmap. Returns True when every point had weather data."""
    global _refreshing
    _refreshing = True
    try:
        return _do_refresh()
    finally:
        _refreshing = False


def _do_refresh() -> bool:
    global _heatmap_cache, _cache_time, _cache_epoch, _cache_missing, _cache_weather
    # Slow work (weather + model) runs without the lock; only the swap is locked.
    if not MODEL_AVAILABLE:
        return False
    try:
        from wildfire_engine.inference.predictor import predictor
        points = predictor.predict_heatmap(resolution=0.5)
        missing = predictor.last_heatmap_missing_points
        weather_time = f"{predictor.last_heatmap_weather_time:%Y-%m-%dT%H:%MZ}"
    except Exception as e:
        logger.warning(f"Model heatmap failed: {e}")
        return False

    points = _filter_land_only(points)
    if not points:
        logger.warning("Heatmap: no point had weather data")
        return False
    with _lock:
        fresh_enough = bool(_heatmap_cache) and time.time() - _cache_epoch < _max_age(_cache_weather)
        if missing and fresh_enough and missing > _cache_missing:
            logger.warning(f"Heatmap refresh incomplete ({missing} points); keeping heatmap from {_cache_time}")
            return False
        _heatmap_cache = points
        _cache_time = datetime.now(timezone.utc).isoformat()
        _cache_epoch = time.time()
        _cache_missing, _cache_weather = missing, weather_time
        saved = {"points": points, "generated_at": _cache_time, "epoch": _cache_epoch, "missing": missing,
                 "weather_time": weather_time}
    _save(saved)
    logger.info(f"Heatmap updated: {len(points)} points, {missing} without weather data")

    from backend.routers.tiles import invalidate_cache, generate_heatmap_image
    invalidate_cache()
    generate_heatmap_image(points)
    logger.info("Heatmap image pre-generated")
    return not missing


def current_map() -> tuple[list[dict], str, int, str | None]:
    """(points, generated_at, missing, hour of the weather used). Empty when there is no recent real heatmap."""
    with _lock:
        if not _heatmap_cache or time.time() - _cache_epoch >= _max_age(_cache_weather):
            return [], "", 0, None
        return _heatmap_cache, _cache_time, _cache_missing, _cache_weather


def current_points() -> tuple[list[dict], str, int]:
    return current_map()[:3]


def _load_snapshot() -> bool:
    """Take the published heatmap if it is newer than the one held. True when a heatmap is held."""
    global _heatmap_cache, _cache_time, _cache_epoch, _cache_missing, _cache_weather, _refreshing
    _refreshing = not _heatmap_cache
    try:
        res = requests.get(SNAPSHOT_URL, timeout=30)
        res.raise_for_status()
        saved = res.json()
        if saved["epoch"] > _cache_epoch:
            points = _filter_land_only(saved["points"])
            with _lock:
                _heatmap_cache, _cache_time = points, saved["generated_at"]
                _cache_epoch, _cache_missing = saved["epoch"], saved["missing"]
                _cache_weather = saved.get("weather_time")
            from backend.routers.tiles import invalidate_cache, generate_heatmap_image
            invalidate_cache()
            generate_heatmap_image(points)
            _save({"points": points, "generated_at": _cache_time, "epoch": _cache_epoch, "missing": _cache_missing,
                   "weather_time": _cache_weather})
            logger.info(f"Heatmap snapshot loaded: {len(points)} points from {_cache_time}")
    except Exception as e:
        logger.warning(f"Could not read the heatmap snapshot: {e}")
    finally:
        _refreshing = False
    return bool(_heatmap_cache)


def _seconds_until_new_weather() -> float:
    """0 when a map must be built now; otherwise the time until the day changes (plus 10 minutes). Building the same
    map again during the day would only use up the Open-Meteo allowance (about 1,100 places each time)."""
    from wildfire_engine.weather.client import model_weather_time
    hour = model_weather_time()
    with _lock:
        current = bool(_heatmap_cache) and not _cache_missing and _cache_weather == f"{hour:%Y-%m-%dT%H:%MZ}"
    return hour.timestamp() + 36 * 3600 + 600 - time.time() if current else 0


def _self_build_due() -> bool:
    """True when today's map should have been published by now, is not held, and the last own try is long enough ago."""
    if SELF_BUILD_AFTER_HOURS <= 0 or time.time() < _next_self_build:
        return False
    from wildfire_engine.weather.client import model_weather_time
    midnight = model_weather_time().timestamp() + 12 * 3600
    return time.time() >= midnight + SELF_BUILD_AFTER_HOURS * 3600 and _seconds_until_new_weather() == 0


def _follow_snapshot() -> int:
    """One round of reading the published map. Returns the seconds to wait before the next round."""
    global _next_self_build
    have = _load_snapshot()
    if _self_build_due():
        _next_self_build = time.time() + SELF_BUILD_RETRY_SECONDS
        logger.warning("Today's heatmap was not published; building it here")
        have = _refresh_cache() or have
    return SNAPSHOT_POLL_SECONDS if have else 60


def _background_worker():
    while SNAPSHOT_URL:
        try:
            time.sleep(_follow_snapshot())
        except Exception as e:  # this thread must survive anything
            logger.warning(f"Heatmap worker: {e}")
            time.sleep(60)
    # A heatmap saved by the last run that is still recent is shown as it is; the first refresh waits
    # until it is due, so a restart does not ask Open-Meteo for ~1,100 places again.
    failures = 0
    while True:
        wait = _seconds_until_new_weather()
        if wait:
            logger.info(f"Heatmap from {_cache_time} is up to date; next one in {int(wait)} s")
            time.sleep(wait)
        try:
            ok = _refresh_cache()
        except Exception as e:
            logger.warning(f"Heatmap refresh crashed: {e}")
            ok = False
        failures = 0 if ok else failures + 1
        if not ok:  # every try asks for all places again, so wait longer after each failure (15 min ... 3 h)
            time.sleep(min(RETRY_SECONDS * 2 ** (failures - 1), REFRESH_SECONDS))
        elif not _seconds_until_new_weather():  # built around midnight UTC: the new day is already due
            time.sleep(60)


_bg_thread = threading.Thread(target=_background_worker, daemon=True)


def start_heatmap_worker():
    if not _bg_thread.is_alive():
        _bg_thread.start()


@router.get("/heatmap")
def get_heatmap(resolution: float = Query(0.5, ge=0.1, le=2.0)):
    points, generated_at, missing, weather_time = current_map()
    # "pending": the first heatmap is still being built. "unavailable": no weather data to build one.
    source = "model" if points else ("pending" if _refreshing else "unavailable")
    return JSONResponse(
        content={
            "points": points,  # cache is already land-filtered
            "cached": bool(points),
            "generated_at": generated_at,
            "weather_time": weather_time,  # 12:00 UTC the day before (what the model needs)
            "source": source,
            "missing_points": missing,  # grid points left out for lack of weather data
            # Set only when a heatmap exists but is too old to be shown as today's risk.
            "expired_at": _cache_time if _heatmap_cache and not points else None,
        },
        # Only a complete heatmap may be cached by browsers.
        headers={"Cache-Control": "public, max-age=300" if points and not missing else "no-store"},
    )
