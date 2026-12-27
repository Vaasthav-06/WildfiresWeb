"""Geo-fences and live fire checks for the GIS dashboard.

Fences are real boundaries only:
  * national park and tiger reserve outlines from OpenStreetMap (frontend/public/gis/geo_fence_zones.geojson)
  * for regions with no official outline, the study area rectangle used by the research
    (frontend/public/gis/boundaries/*), clearly marked as not official.
Around each region a watch ring (RING_KM wide) catches fires that are close but outside.

Fires are NASA FIRMS near-real-time detections (VIIRS NOAA-20, NOAA-21, S-NPP and MODIS),
fetched live for India and cached for CACHE_SECONDS. Nothing is invented: if FIRMS cannot be
reached the source is reported as failed and no points are shown for it.
"""

from __future__ import annotations

import json
import logging
import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import requests
from shapely import contains_xy
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
GIS = ROOT / "frontend" / "public" / "gis"
REGIONS_JSON = ROOT / "frontend" / "src" / "lib" / "regions.data.json"

REGION_ORDER = ("corbett", "similipal", "jyotikuchi", "laisong", "kukrail")
RING_KM = 5.0
MAX_DAYS = 5  # FIRMS area API accepts 1..5 days
CACHE_SECONDS = 15 * 60
INDIA_BBOX = "68,6,98,38"  # download box; it also covers parts of neighbouring countries
OUTLINE = ROOT / "data" / "india_ne10m_mainland.geojson"  # mainland India, the same outline as the risk map
FETCH_TIMEOUT = (5, 30)    # seconds to connect / to wait for data
FIRST_WAIT_SECONDS = 8     # with nothing saved yet, a visitor waits at most this long for the first download
RETRY_SECONDS = 60         # after a failed download, NASA is left alone for this long
MAX_AGE_SECONDS = 24 * 3600  # an older copy is not shown as "live" any more

SOURCES = {
    "VIIRS_NOAA20_NRT": "VIIRS · NOAA-20",
    "VIIRS_NOAA21_NRT": "VIIRS · NOAA-21",
    "VIIRS_SNPP_NRT": "VIIRS · Suomi NPP",
    "MODIS_NRT": "MODIS · Terra/Aqua",
}
KIND_LABEL = {
    "national_park": "National park",
    "tiger_reserve": "Tiger reserve",
    "study_area": "Study area (approximate)",
}


class FirmsUnavailable(RuntimeError):
    pass


# ---------- geometry helpers ----------

def _projector(lat0: float, lon0: float):
    """Local equal-distance projection in km around (lat0, lon0); error < 0.5 % within 100 km."""
    kx = 111.320 * math.cos(math.radians(lat0))
    ky = 110.574

    def fwd(x, y, z=None):
        return (x - lon0) * kx, (y - lat0) * ky

    def inv(x, y, z=None):
        return x / kx + lon0, y / ky + lat0

    return fwd, inv


def _area_km2(geom) -> float:
    """Area in an equal-area projection, the same formula as data/regions.json, so every page shows one figure."""
    def equal_area(x, y, z=None):
        lat = math.radians(y)
        return 6371.0088 * math.radians(x) * math.cos(lat), 6371.0088 * lat
    return round(transform(equal_area, geom).area, 1)


def _round_coords(geom, nd: int = 5):
    return transform(lambda x, y, z=None: (round(x, nd), round(y, nd)), geom)


@lru_cache(maxsize=1)
def fences() -> dict:
    """All fences, per region, with exact areas and the watch ring. Built once per process."""
    regions_meta = json.loads(REGIONS_JSON.read_text(encoding="utf-8"))
    osm = json.loads((GIS / "geo_fence_zones.geojson").read_text(encoding="utf-8"))
    by_region: dict[str, list[dict]] = {}
    for f in osm["features"]:
        p = f["properties"]
        kind = "national_park" if p["zone_type"] == "core_zone" else "tiger_reserve"
        by_region.setdefault(p["region_id"], []).append({"kind": kind, "name": p["name"],
                                                         "geom": shape(f["geometry"]), "official": True,
                                                         "source": "OpenStreetMap"})
    out = []
    for rid in REGION_ORDER:
        meta = regions_meta[rid]
        zones = by_region.get(rid)
        if not zones:
            b = json.loads((GIS / "boundaries" / f"{rid}_boundary.geojson").read_text(encoding="utf-8"))
            bp = b["features"][0]["properties"]
            zones = [{"kind": "study_area", "name": bp["name"], "geom": shape(b["features"][0]["geometry"]),
                      "official": False, "source": bp.get("description", "Study rectangle")}]
        union = unary_union([z["geom"] for z in zones])
        c = union.centroid
        fwd, inv = _projector(c.y, c.x)
        union_km = transform(fwd, union)
        ring_km = union_km.buffer(RING_KM, quad_segs=8).difference(union_km)
        ring = _round_coords(transform(inv, ring_km))
        # largest zone first so smaller ones draw on top
        zones.sort(key=lambda z: -transform(fwd, z["geom"]).area)
        zone_out = []
        for i, z in enumerate(zones):
            zone_out.append({
                "id": f"{rid}-{z['kind']}",
                "kind": z["kind"], "kind_label": KIND_LABEL[z["kind"]],
                "name": z["name"], "official": z["official"], "source": z["source"],
                "area_km2": _area_km2(z["geom"]),
                "perimeter_km": round(transform(fwd, z["geom"]).length, 1),
                "geom": z["geom"],
            })
        w, s, e, n = ring.bounds
        out.append({
            "id": rid, "name": meta["name"], "state": meta["state"],
            "official": bool(meta["official_boundary"]),
            "boundary_source": meta["source"],
            "elevation_m": [meta["elevation_min_m"], meta["elevation_max_m"]],
            "zones": zone_out, "union": union, "union_km": union_km, "fwd": fwd,
            "ring": ring, "ring_area_km2": round(ring_km.area, 1),
            "bbox": [round(w, 4), round(s, 4), round(e, 4), round(n, 4)],
        })
    return {"regions": out}


def fences_geojson() -> dict:
    """Public shape of the fences (no shapely objects)."""
    regions = []
    for r in fences()["regions"]:
        regions.append({
            "id": r["id"], "name": r["name"], "state": r["state"], "official": r["official"],
            "boundary_source": r["boundary_source"], "elevation_m": r["elevation_m"],
            "bbox": r["bbox"], "ring_km": RING_KM, "ring_area_km2": r["ring_area_km2"],
            "zones": {"type": "FeatureCollection", "features": [
                {"type": "Feature",
                 "properties": {k: v for k, v in z.items() if k != "geom"} | {"region_id": r["id"]},
                 "geometry": mapping(_round_coords(z["geom"]))}
                for z in r["zones"]]},
            "ring": {"type": "Feature", "properties": {"region_id": r["id"], "kind": "ring"},
                     "geometry": mapping(r["ring"])},
        })
    return {"ring_km": RING_KM, "regions": regions}


# ---------- FIRMS ----------

@lru_cache(maxsize=1)
def _india():
    from shapely import prepare
    gj = json.loads(OUTLINE.read_text(encoding="utf-8"))
    geom = unary_union([shape(f["geometry"]) for f in gj["features"]])
    prepare(geom)
    return geom


def _mark_india(rows: list[dict]) -> None:
    """Set in_india on every row (the download box also holds fires of neighbouring countries)."""
    if rows:
        inside = contains_xy(_india(), [r["lon"] for r in rows], [r["lat"] for r in rows])
        for r, ok in zip(rows, inside):
            r["in_india"] = bool(ok)


_cache: dict = {"at": 0.0, "data": None}
_cache_lock = threading.Lock()


def _api_key() -> str:
    return os.environ.get("FIRMS_API_KEY", "").strip()


def _confidence(raw: str, instrument: str) -> str:
    raw = (raw or "").strip().lower()
    if instrument == "MODIS":
        try:
            v = float(raw)
        except ValueError:
            return "nominal"
        return "high" if v >= 80 else "low" if v < 30 else "nominal"
    return {"h": "high", "n": "nominal", "l": "low"}.get(raw[:1], "nominal")


def _fetch_source(key: str, source: str) -> tuple[list[dict], str | None]:
    url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{source}/{INDIA_BBOX}/{MAX_DAYS}"
    try:
        r = requests.get(url, timeout=FETCH_TIMEOUT)
        r.raise_for_status()
    except requests.RequestException as e:
        # never log the URL: it contains the key
        return [], f"request failed ({type(e).__name__})"
    lines = r.text.strip().splitlines()
    if not lines or "latitude" not in lines[0]:
        return [], (lines[0][:120] if lines else "empty response")
    head = lines[0].split(",")
    ix = {h: i for i, h in enumerate(head)}
    rows = []
    for line in lines[1:]:
        p = line.split(",")
        try:
            t = p[ix["acq_time"]].zfill(4)
            when = datetime.strptime(f"{p[ix['acq_date']]} {t}", "%Y-%m-%d %H%M").replace(tzinfo=timezone.utc)
            instrument = p[ix["instrument"]]
            rows.append({
                "lat": float(p[ix["latitude"]]), "lon": float(p[ix["longitude"]]),
                "time_utc": when.isoformat().replace("+00:00", "Z"),
                "source": source, "satellite": p[ix["satellite"]], "instrument": instrument,
                "confidence": _confidence(p[ix["confidence"]], instrument),
                "frp_mw": float(p[ix["frp"]]) if p[ix["frp"]] else None,
                "daynight": "day" if p[ix["daynight"]] == "D" else "night",
                "pixel_km": round(float(p[ix["scan"]]) * float(p[ix["track"]]), 3),
                # VIIRS: I-4 band brightness temperature; MODIS: band 21/22 (kelvin)
                "brightness_k": float(p[ix["bright_ti4"]] if "bright_ti4" in ix else p[ix["brightness"]]),
            })
        except (KeyError, ValueError, IndexError):
            continue
    return rows, None


def _fetch_all() -> dict:
    key = _api_key()
    if not key:
        raise FirmsUnavailable("FIRMS_API_KEY is not set on the server")
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        results = dict(zip(SOURCES, pool.map(lambda s: _fetch_source(key, s), SOURCES)))
    for rows, _ in results.values():
        _mark_india(rows)
    # The box is large and always holds some fires, so a feed with no row at all in 5 days has sent no data
    # (Suomi NPP in December 2026). That must not look like "no fires".
    sources = [{"id": s, "label": SOURCES[s], "ok": err is None, "no_data": err is None and not rows,
                "detections_india": sum(r["in_india"] for r in rows), "error": err}
               for s, (rows, err) in results.items()]
    # A feed without any data cannot tell that there is no fire, so on its own it does not count.
    if not any(s["ok"] and not s["no_data"] for s in sources):
        raise FirmsUnavailable("NASA FIRMS could not be reached")
    rows = [r for s, (rs, _) in results.items() for r in rs]
    return {"fetched_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "sources": sources, "rows": rows}


_retry_at = 0.0                               # no new download before this time (after a failure)
_download: threading.Event | None = None      # set when the running download has ended
_download_started = 0.0


def _start_download() -> threading.Event:
    """Start one download in the background, or return the one that is already running."""
    global _download, _download_started
    with _cache_lock:
        if _download is not None and not _download.is_set():
            return _download
        done = _download = threading.Event()
        _download_started = time.time()

    def run():
        global _retry_at
        try:
            data = _fetch_all()
            with _cache_lock:
                _cache.update(at=time.time(), data=data)
            _retry_at = 0.0
        except Exception as e:  # keep serving the older copy; its fetched_at shows its age
            _retry_at = time.time() + RETRY_SECONDS
            logger.warning("FIRMS download failed: %s", type(e).__name__)
        finally:
            done.set()

    threading.Thread(target=run, name="FIRMS download", daemon=True).start()
    return done


def _india_fires() -> dict:
    """Latest FIRMS rows. After CACHE_SECONDS the old copy is still served while a download runs in the
    background. With no usable copy, visitors wait only during the first FIRST_WAIT_SECONDS of the download
    and get FirmsUnavailable after that, so a slow NASA server cannot hold up the rest of the site."""
    if not _api_key():
        raise FirmsUnavailable("FIRMS_API_KEY is not set on the server")
    with _cache_lock:
        data, age = _cache["data"], time.time() - _cache["at"]
    may_download = time.time() >= _retry_at
    if data is not None and age < MAX_AGE_SECONDS:
        if age >= CACHE_SECONDS and may_download:
            _start_download()
        return data
    if may_download:
        failed_before = _retry_at > 0
        done = _start_download()
        if not failed_before:  # after a failure nobody waits again; the page asks once more by itself
            done.wait(max(0.0, _download_started + FIRST_WAIT_SECONDS - time.time()))
        with _cache_lock:
            data, age = _cache["data"], time.time() - _cache["at"]
        if data is not None and age < MAX_AGE_SECONDS:
            return data
    raise FirmsUnavailable("NASA FIRMS could not be reached")


def _classify(rows: list[dict], region: dict) -> list[dict]:
    if not rows:
        return []
    w, s, e, n = region["bbox"]
    near = [r for r in rows if s <= r["lat"] <= n and w <= r["lon"] <= e]
    if not near:
        return []
    fwd = region["fwd"]
    out = []
    for r in near:
        x, y = fwd(r["lon"], r["lat"])
        inside_union = bool(contains_xy(region["union_km"], x, y))
        if inside_union:
            zones = [z["kind"] for z in region["zones"] if contains_xy(z["geom"], r["lon"], r["lat"])]
            status, dist = "inside", 0.0
        else:
            dist = region["union_km"].distance(Point(x, y))
            if dist > RING_KM:
                continue
            zones, status = [], "ring"
        out.append(r | {"region_id": region["id"], "status": status, "zones": zones,
                        "distance_km": round(float(dist), 2)})
    return out


_live_memo: dict[int, tuple[tuple, dict]] = {}


def live_fires(days: int) -> dict:
    """Fires inside each fence or within RING_KM of it, for the last `days` days (1..5).
    Worked out once per download and minute, then reused for every visitor."""
    days = max(1, min(MAX_DAYS, int(days)))
    data = _india_fires()
    minute = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    key = (data["fetched_at"], minute)
    memo = _live_memo.get(days)
    if memo and memo[0] == key:
        return memo[1]
    out = _live_fires(days, data, minute)
    _live_memo[days] = (key, out)
    return out


def _live_fires(days: int, data: dict, now: datetime) -> dict:
    cutoff = now - timedelta(days=days)
    cut = cutoff.isoformat().replace("+00:00", "Z")
    rows = [r for r in data["rows"] if r["time_utc"] >= cut]
    detections, per_region = [], []
    for region in fences()["regions"]:
        found = _classify(rows, region)
        found.sort(key=lambda d: d["time_utc"], reverse=True)
        detections.extend(found)
        inside = [d for d in found if d["status"] == "inside"]
        per_region.append({
            "region_id": region["id"],
            "inside": len(inside), "ring": len(found) - len(inside),
            "high_confidence": sum(d["confidence"] == "high" for d in found),
            "max_frp_mw": max((d["frp_mw"] for d in found if d["frp_mw"] is not None), default=None),
            "latest_utc": found[0]["time_utc"] if found else None,
        })
    # stable ids, newest first
    detections.sort(key=lambda d: d["time_utc"], reverse=True)
    for i, d in enumerate(detections, 1):
        d["id"] = f"F{i:04d}"
    return {
        "fetched_at": data["fetched_at"], "days": days, "since_utc": cut,
        "ring_km": RING_KM, "cache_minutes": CACHE_SECONDS // 60,
        "sources": data["sources"],
        "india_total": sum(r["in_india"] for r in rows),
        "regions": per_region, "detections": detections,
    }
