import os
import time
import threading
import json
import logging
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
_cache_source: str = ""  # "model" or "synthetic"
_cache_degraded: bool = False  # True when the cached heatmap was scored with fallback (not live) weather
_refreshing: bool = False  # a refresh is running (the first one takes a few minutes, see predictor pacing)
_lock = threading.Lock()

MODEL_AVAILABLE = os.environ.get("HEATMAP_USE_MODEL", "1") != "0"
# Each refresh asks the weather API for ~1,100 places. Open-Meteo's free tier allows about 10,000 per day,
# so refreshing every 5 min got us blocked; every 3 h is ~8,800/day and leaves room for /predict clicks.
REFRESH_SECONDS = int(os.environ.get("HEATMAP_REFRESH_SECONDS", "10800"))
RETRY_SECONDS = int(os.environ.get("HEATMAP_RETRY_SECONDS", "900"))  # after a refresh without live weather
# A heatmap built on live weather is kept over a fallback-weather one until it is this old.
MAX_STALE_SECONDS = int(os.environ.get("HEATMAP_MAX_STALE_SECONDS", "21600"))

_INDIA_POLY = None
_GEOJSON_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "india.geojson"


def _load_india():
    global _INDIA_POLY
    if _INDIA_POLY is not None:
        return _INDIA_POLY
    if not _GEOJSON_PATH.exists():
        return None
    from shapely.geometry import shape, Point
    with open(_GEOJSON_PATH) as f:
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


def _generate_synthetic_heatmap(resolution: float = 0.5) -> list[dict]:
    import math

    points = []
    lat = 6.5
    now = datetime.now()
    month = now.month
    day_of_year = now.timetuple().tm_yday
    minute_of_day = now.hour * 60 + now.minute
    time_seed = math.sin(2 * math.pi * minute_of_day / 1440)

    while lat <= 38.0:
        lon = 67.0
        while lon <= 98.0:
            if _is_on_land(lat, lon):
                lat_factor = 1.0 - abs(lat - 22.0) / 20.0
                lon_factor = 1.0 - abs(lon - 80.0) / 15.0
                seasonal = 0.25 + 0.75 * (0.5 + 0.5 * math.sin(2 * math.pi * (month - 3) / 12))
                time_var = 0.2 * math.sin(time_seed + lat * 2.0) * math.cos(time_seed + lon * 1.5)
                base = lat_factor * lon_factor * seasonal * 100
                risk = max(0, min(100, base * (0.85 + time_var) * (0.9 + 0.2 * math.sin(lat * lon * 0.01))))

                if risk > 1:
                    points.append({"lat": round(lat, 4), "lon": round(lon, 4), "risk": round(risk, 2)})
            lon += resolution
        lat += resolution

    return points


def _refresh_cache() -> bool:
    """Rebuild the heatmap. Returns True when it was built on live weather by the model."""
    global _refreshing
    _refreshing = True
    try:
        return _do_refresh()
    finally:
        _refreshing = False


def _do_refresh() -> bool:
    global _heatmap_cache, _cache_time, _cache_epoch, _cache_source, _cache_degraded
    # Slow work (weather + model) runs without the lock; only the swap is locked.
    points = None
    source = "model"
    degraded = False
    try:
        if MODEL_AVAILABLE:
            from wildfire_engine.inference.predictor import predictor
            points = predictor.predict_heatmap(resolution=0.5)
            degraded = bool(getattr(predictor, "last_heatmap_weather_degraded", False))
            if degraded:
                logger.warning(
                    f"Heatmap: {getattr(predictor, 'last_heatmap_fallback_points', '?')} points used fallback weather"
                )
        if not points:
            points = _generate_synthetic_heatmap(resolution=0.5)
            source, degraded = "synthetic", False
    except Exception as e:
        logger.warning(f"Model heatmap failed, using synthetic: {e}")
        points = _generate_synthetic_heatmap(resolution=0.5)
        source, degraded = "synthetic", False

    points = _filter_land_only(points)
    good = source == "model" and not degraded
    with _lock:
        have_good = bool(_heatmap_cache) and _cache_source == "model" and not _cache_degraded
        if not good and have_good and time.time() - _cache_epoch < MAX_STALE_SECONDS:
            # Keep the older heatmap built on real weather rather than show fallback-weather risk.
            logger.warning(f"Heatmap refresh without live weather; keeping heatmap from {_cache_time}")
            return False
        _heatmap_cache = points
        _cache_time = datetime.now(timezone.utc).isoformat()
        _cache_epoch = time.time()
        _cache_source = source
        _cache_degraded = degraded
    logger.info(f"Heatmap updated: {len(points)} points (source={source}, weather_degraded={degraded})")

    from backend.routers.tiles import invalidate_cache, generate_heatmap_image
    invalidate_cache()
    generate_heatmap_image(points)
    logger.info("Heatmap image pre-generated")
    return good


def _background_worker():
    while True:
        try:
            ok = _refresh_cache()
        except Exception as e:
            logger.warning(f"Heatmap refresh crashed: {e}")
            ok = False
        time.sleep(REFRESH_SECONDS if ok else min(RETRY_SECONDS, REFRESH_SECONDS))


_bg_thread = threading.Thread(target=_background_worker, daemon=True)


def start_heatmap_worker():
    if not _bg_thread.is_alive():
        _bg_thread.start()


@router.get("/heatmap")
def get_heatmap(resolution: float = Query(0.5, ge=0.1, le=2.0)):
    with _lock:
        points = _heatmap_cache
        cache_time = _cache_time
        source = _cache_source
        degraded = _cache_degraded

    if not points:
        points = _generate_synthetic_heatmap(resolution=resolution)  # already land-filtered
        cache_time = datetime.now(timezone.utc).isoformat()
        # "pending": the first model heatmap is still being built; this is a rough placeholder.
        source, degraded = ("pending" if _refreshing else "synthetic"), False

    return JSONResponse(
        content={
            "points": points,  # cache is already land-filtered
            "cached": bool(points) and points is _heatmap_cache,
            "generated_at": cache_time,
            "source": source,  # "model", "synthetic" (model unavailable) or "pending" (first build running)
            "weather_degraded": degraded,  # True: live weather was unavailable, risk values are estimates
        },
        # Only a model heatmap built on live weather may be cached by browsers; placeholders and
        # fallback-weather data must be re-checked so the real heatmap shows up as soon as it exists.
        headers={"Cache-Control": "public, max-age=300" if source == "model" and not degraded else "no-store"},
    )
