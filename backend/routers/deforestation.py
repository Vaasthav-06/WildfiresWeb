"""Vegetation trend (deforestation) page API. Every number comes from Sentinel-2 L2A NDVI:
stored yearly values for the monitored reserves, or a live measurement for a drawn rectangle."""

import json
import logging
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend import settings
from backend.middleware.rate_limit import rate_limit
from backend.services.database import DatabaseUnavailable, query, query_strict
from backend.services.satellite_provider import (
    CLOUD_FILTER_PCT, DATA_SOURCE, DATA_SOURCE_PREFIX, SatelliteBudgetExceeded, SatelliteBusy,
    SatelliteServiceError, browser_link, get_provider, scan_slot, season_dates,
)
from backend.services.vegetation_trend import SERIES_FIRST_YEAR, TREND_THRESHOLD, summarize

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/deforestation", tags=["deforestation"])

# West, south, east, north of India's island groups, which the mainland outline does not hold.
ISLANDS = ((92.1, 6.5, 94.4, 13.8), (71.6, 8.1, 74.1, 12.5))  # Andaman and Nicobar, Lakshadweep
MIN_SHARE_IN_INDIA = 0.5
MIN_AREA_KM2 = 1
MAX_AREA_KM2 = 10_000
VEGETATED_THRESHOLD = 0.4

_ZONES_TTL_S = 600  # stored values change only when the seeding script runs
_zones_cache: tuple[float, dict] | None = None
_zones_lock = threading.Lock()
_sat_limit = rate_limit("satellite", settings.RATE_SATELLITE_PER_HOUR, 3600, "satellite measurements")
_area_day = rate_limit("area-day", settings.RATE_AREA_PER_DAY, 86400, "area measurements today")


def _last_complete_year() -> int:
    today = datetime.now(timezone.utc).date()
    year = today.year
    while season_dates(year)[1] >= today:
        year -= 1
    return year


def _method() -> dict:
    start, end = season_dates(2000)
    return {
        "satellite": "Sentinel-2 Level-2A (ESA Copernicus)",
        "index": "NDVI = (B08 - B04) / (B08 + B04)",
        "season": f"{start:%d %b} - {end:%d %b} each year",
        "per_pixel": "median NDVI of all clear images in the season (cloud, shadow and cirrus pixels removed)",
        "per_area": "median of the pixel values",
        "vegetated_threshold": VEGETATED_THRESHOLD,
        "cloud_filter_pct": CLOUD_FILTER_PCT,
        "trend_rule": (f"A straight line is fitted through all years. 'Declining' or 'improving' when that line "
                       f"changes by more than {TREND_THRESHOLD} NDVI over the period; otherwise 'stable'."),
        "trend_threshold": TREND_THRESHOLD,
        "source": DATA_SOURCE,
    }


def _load_zones() -> dict:
    try:
        rows = query_strict(
            """SELECT z.id, z.name, z.state, z.area_ha,
                      z.metadata->>'real_source' AS boundary_source,
                      COALESCE((z.metadata->>'official_boundary')::boolean, false) AS official_boundary,
                      ST_AsGeoJSON(ST_SimplifyPreserveTopology(z.geom, 0.0005), 5) AS geojson,
                      v.year, v.ndvi, v.vegetation_cover_pct AS vegetated_pct
               FROM zones z
               JOIN vegetation_history v ON v.zone_id = z.id
               WHERE z.type = 'reserve' AND z.geom IS NOT NULL AND v.notes LIKE %s
               ORDER BY z.name, v.year""",
            (f"{DATA_SOURCE_PREFIX}%",),
        )
    except DatabaseUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "The vegetation database cannot be reached right now. Please try again shortly.")

    zones: dict[int, dict] = {}
    for r in rows:
        z = zones.get(r["id"])
        if z is None:
            geometry = json.loads(r["geojson"])
            start, end = season_dates(_last_complete_year())
            z = zones[r["id"]] = {
                "id": r["id"], "name": r["name"], "state": r["state"],
                "area_ha": float(r["area_ha"]) if r["area_ha"] is not None else None,
                "official_boundary": bool(r["official_boundary"]),
                "boundary_source": r["boundary_source"],
                "geometry": geometry,
                "browser_url": browser_link(geometry, start, end),
                "yearly": [],
            }
        z["yearly"].append({"year": r["year"], "ndvi": round(float(r["ndvi"]), 4),
                            "vegetated_pct": round(float(r["vegetated_pct"]), 1)
                            if r["vegetated_pct"] is not None else None})

    out = []
    for z in zones.values():
        z["summary"] = summarize(z["yearly"])
        out.append(z)
    out.sort(key=lambda z: z["summary"]["fitted_change"])  # biggest decline first
    return {"method": _method(), "zones": out}


def _zones_payload() -> dict:
    global _zones_cache
    with _zones_lock:
        if _zones_cache and time.monotonic() - _zones_cache[0] < _ZONES_TTL_S:
            return _zones_cache[1]
        payload = _load_zones()
        _zones_cache = (time.monotonic(), payload)
        return payload


@router.get("/zones")
def get_zones():
    """Monitored reserves with their boundary and measured yearly NDVI (one request for the whole page)."""
    return _zones_payload()


@router.get("/zones/{zone_id}")
def get_zone(zone_id: int):
    for z in _zones_payload()["zones"]:
        if z["id"] == zone_id:
            return z
    raise HTTPException(status.HTTP_404_NOT_FOUND, "No measured vegetation data for this zone.")


class AreaRequest(BaseModel):
    south: float = Field(ge=-90, le=90)
    west: float = Field(ge=-180, le=180)
    north: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)


def _share_in_india(s: float, w: float, n: float, e: float) -> float:
    from shapely.geometry import box
    from backend.services.geofence_live import _india
    drawn = box(w, s, e, n)
    if any(box(*i).contains(drawn) for i in ISLANDS):
        return 1.0
    return _india().intersection(drawn).area / drawn.area


def _area_km2(s: float, w: float, n: float, e: float) -> float:
    return (n - s) * 111.32 * (e - w) * 111.32 * math.cos(math.radians((n + s) / 2))


@router.post("/analyze-area", dependencies=[Depends(_sat_limit), Depends(_area_day)])
def analyze_area(body: AreaRequest):
    """Measure a drawn rectangle live from Sentinel-2, one value per year (same method as the zones)."""
    s, n = sorted((body.south, body.north))
    w, e = sorted((body.west, body.east))
    area = _area_km2(s, w, n, e)
    if area < MIN_AREA_KM2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            f"The rectangle is too small ({area:.2f} km²). Draw at least {MIN_AREA_KM2} km².")
    if area > MAX_AREA_KM2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY,
                            f"The rectangle is too large ({area:,.0f} km²). Zoom in and draw at most {MAX_AREA_KM2:,} km².")
    if _share_in_india(s, w, n, e) < MIN_SHARE_IN_INDIA:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Draw the rectangle inside India.")

    provider = get_provider()
    if not (provider.client_id and provider.client_secret):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "Live satellite measurement is not configured on this server.")

    geometry = {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}
    years = list(range(SERIES_FIRST_YEAR, _last_complete_year() + 1))
    try:
        with scan_slot(), ThreadPoolExecutor(max_workers=len(years)) as pool:  # shared with NDVI Change scans
            stats = list(pool.map(lambda y: provider.fetch_period_stats(geometry, *season_dates(y)), years))
    except SatelliteBusy:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The server is busy measuring other areas. Try again in a minute.")
    except (SatelliteBudgetExceeded, SatelliteServiceError) as e:
        # One failed year would leave a gap in the trend, so the whole measurement is reported as failed.
        # Years that did arrive are saved, so a second try is quick.
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))

    yearly = []
    for year, st in zip(years, stats):
        if not st:
            continue
        total = st["pixels_total"] or 0
        yearly.append({
            "year": year,
            "ndvi": round(st["median_ndvi"], 4),
            "vegetated_pct": round(st["vegetated_pct"], 1),
            "p10_ndvi": round(st["p10_ndvi"], 4) if not math.isnan(st["p10_ndvi"]) else None,
            "p90_ndvi": round(st["p90_ndvi"], 4) if not math.isnan(st["p90_ndvi"]) else None,
            "clear_pct": round(st["pixels_clear"] / total * 100, 1) if total else None,
        })
    if not yearly:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY,
                            "Sentinel-2 has no clear images of this area in any season. Draw a different area.")

    overlaps = query(
        """SELECT name FROM zones WHERE type = 'reserve' AND geom IS NOT NULL
           AND ST_Intersects(geom, ST_MakeEnvelope(%s, %s, %s, %s, 4326)) ORDER BY name""",
        (w, s, e, n),
    )
    last = yearly[-1]["year"]
    return {
        "bounds": {"south": round(s, 5), "west": round(w, 5), "north": round(n, 5), "east": round(e, 5)},
        "area_km2": round(area, 1),
        "pixel_size_m": stats[next(i for i, st in enumerate(stats) if st)]["pixel_size_m"],
        "overlapping_zones": [r["name"] for r in overlaps],
        "yearly": yearly,
        "missing_years": [y for y, st in zip(years, stats) if not st],
        "summary": summarize(yearly),
        "browser_url": browser_link(geometry, *season_dates(last)),
        "method": _method(),
    }
