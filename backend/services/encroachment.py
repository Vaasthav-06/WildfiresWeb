"""Forest-change (encroachment) analysis for the case-study reserves.

Input: yearly Sentinel-2 L2A composites saved as 5-band GeoTIFFs (NDVI, EVI, NBR, NDMI, BSI;
median of all cloud-masked images of the calendar year, 20 m; see scripts/imagery/download_indices_free.py).

For a pair of years the analysis:
  1. reads only the reserve boundary plus a 1 km ring around it,
  2. classifies land cover in both years with the region's Random Forest (trained on ESA WorldCover labels),
  3. labels each pixel with a change class using land-cover transitions and index changes,
  4. groups changed pixels into patches (8-connected, at least MIN_PATCH_HA) with exact pixel areas,
  5. caches the result and the class maps on disk, so the same pair loads instantly next time.

No value is estimated or filled in: pixels without a clear image in either year are left out and counted.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import threading
import time
from collections import OrderedDict
from datetime import date, datetime
from pathlib import Path
from typing import Any

import numpy as np
from scipy import ndimage

from backend.services.rf_classifier import CLASS_NAMES, train_or_load

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parents[2]
IMAGERY_DIR = ROOT / "data" / "imagery"
BOUNDARY_DIR = ROOT / "frontend" / "public" / "gis" / "boundaries"
CACHE_DIR = ROOT / "data" / "cache" / "encroachment"
ALGO_VERSION = "8"  # bump when the method changes; old cache entries are then ignored  # bump when the method changes; old cache entries are then ignored

INDICES = ("ndvi", "evi", "nbr", "ndmi", "bsi")
RING_M = 1000          # width of the ring around the boundary that is also analysed
MIN_PATCH_HA = 0.5     # smallest patch reported (about 12 Sentinel-2 pixels of 20 m)
SIMPLIFY_DEG = 0.0001  # polygon simplification (about 10 m, half a pixel)

# A pixel "agrees" with a loss when an index moves past these limits (before -> after).
# BSI (bare soil) rises when vegetation is removed, the others fall.
LOSS_SIGNALS = {"ndvi": 0.10, "evi": 0.08, "nbr": 0.10, "ndmi": 0.08, "bsi": 0.05}

LC_COLORS = {
    "Forest": "#15803D", "Agriculture": "#EAB308", "Settlement/construction": "#B91C1C",
    "Bare soil": "#A16207", "Water": "#2563EB", "Other vegetation": "#86EFAC",
}
FOREST, AGRI, BUILT, BARE, WATER, OTHER_VEG = range(6)

# Change classes: (key, label, colour, is a loss). A loss counts as FOREST loss only where the land was forest
# before; new buildings or burns on farmland and other land are reported apart (other_loss_*).
CHANGE_CLASSES = [
    ("none", "No significant change", "#94A3B8", False),
    ("degradation", "Forest degradation", "#F97316", True),
    ("clearing", "Forest cleared", "#DC2626", True),
    ("agriculture", "Forest to farmland", "#EAB308", True),
    ("built", "New built-up area", "#A21CAF", True),
    ("burn", "Burn scar", "#7F1D1D", True),
    ("regrowth", "Vegetation regrowth", "#16A34A", False),
    ("water", "Water-level change", "#0284C7", False),
]
WATER_CHANGE = 7
DIP_NDVI = 0.05  # a one-year fall of the whole area that is this large and then recovers gets a warning
# A pixel counts as water in a year when its NDVI is below this (open water is negative).
WATER_NDVI = 0.0
NODATA = 255


class ImageryUnavailable(RuntimeError):
    pass


# ── Files ────────────────────────────────────────────────────────────────────────

_raster_index: tuple[float, dict[str, dict[int, Path]]] | None = None
_index_lock = threading.Lock()


def _rasters() -> dict[str, dict[int, Path]]:
    """{region: {year: path}} for every *_<year>_indices.tif, refreshed at most once a minute."""
    global _raster_index
    with _index_lock:
        if _raster_index and time.monotonic() - _raster_index[0] < 60:
            return _raster_index[1]
        found: dict[str, dict[int, Path]] = {}
        for p in IMAGERY_DIR.rglob("*_indices.tif"):
            parts = p.stem.split("_")
            if len(parts) >= 3 and parts[-2].isdigit() and len(parts[-2]) == 4:
                found.setdefault("_".join(parts[:-2]).lower(), {})[int(parts[-2])] = p
        _raster_index = (time.monotonic(), found)
        return found


def _raster(region: str, year: int) -> Path:
    path = _rasters().get(region, {}).get(year)
    if path is None:
        raise ImageryUnavailable(f"No satellite composite for {region} in {year}.")
    return path


def _boundary(region: str) -> dict:
    path = BOUNDARY_DIR / f"{region}_boundary.geojson"
    if not path.exists():
        raise ImageryUnavailable(f"No boundary file for {region}.")
    return json.loads(path.read_text("utf-8"))["features"][0]


def _to_local_m(lat0: float):
    k = math.cos(math.radians(lat0))
    fwd = lambda x, y, z=None: (np.asarray(x) * 111_320 * k, np.asarray(y) * 110_574)  # noqa: E731
    inv = lambda x, y, z=None: (np.asarray(x) / (111_320 * k), np.asarray(y) / 110_574)  # noqa: E731
    return fwd, inv


def _geometries(region: str):
    """(reserve polygon, reserve + ring polygon, reserve area in ha) in lon/lat."""
    from shapely.geometry import shape
    from shapely.ops import transform

    geom = shape(_boundary(region)["geometry"])
    fwd, inv = _to_local_m(geom.centroid.y)
    local = transform(fwd, geom)
    ring = transform(inv, local.buffer(RING_M))
    return geom, ring, local.area / 10_000


def _year_info(region: str, year: int) -> dict:
    path = _raster(region, year)
    exported = datetime.fromtimestamp(path.stat().st_mtime).date()
    complete = exported > date(year, 12, 31)
    return {
        "year": year,
        "period": f"1 Jan {year} - {'31 Dec' if complete else exported.strftime('%d %b')} {year}",
        "complete_year": complete,
        "exported": exported.isoformat(),
    }


def regions() -> list[dict]:
    """Reserves that have a boundary and at least two yearly composites."""
    out = []
    for region, years in sorted(_rasters().items()):
        if len(years) < 2:
            continue
        try:
            feat = _boundary(region)
            geom, _, area_ha = _geometries(region)
        except Exception as e:  # missing or broken boundary: skip the region
            logger.warning("encroachment: skipping %s (%s)", region, e)
            continue
        p = feat.get("properties", {})
        minx, miny, maxx, maxy = geom.bounds
        out.append({
            "id": region,
            "name": p.get("name", region.title()),
            "state": p.get("state"),
            "official_boundary": p.get("type") == "boundary",
            "boundary_source": p.get("description"),
            "area_ha": round(area_ha, 1),
            "bbox": [round(v, 5) for v in (minx, miny, maxx, maxy)],
            "years": [_year_info(region, y) for y in sorted(years)],
        })
    return out


def method() -> dict:
    return {
        "imagery": "Sentinel-2 Level-2A surface reflectance, 20 m pixels",
        "composite": ("For each year, the per-pixel median of every image of the calendar year after removing "
                      "cloud, cloud-shadow, cirrus and snow pixels (scene classes 3, 8, 9, 10, 11 and QA60 cloud bits)."),
        "indices": {
            "ndvi": "NDVI, greenness: (NIR - Red) / (NIR + Red)",
            "evi": "EVI, greenness that stays sensitive in dense canopy",
            "nbr": "NBR, burn and disturbance: (NIR - SWIR2) / (NIR + SWIR2)",
            "ndmi": "NDMI, leaf moisture: (NIR - SWIR1) / (NIR + SWIR1)",
            "bsi": "BSI, bare soil: rises when ground is exposed",
        },
        "land_cover": ("Random Forest per region (200 trees) trained on ESA WorldCover 2021 (v200) labels sampled "
                       "inside the study area, applied to both years."),
        "change_rules": [
            ("Water-level change (checked first, never counted as forest loss): the pixel or a neighbour is water in "
             "any year with images (NDVI below 0), is classified as water in either compared year, or lies inside an "
             "OpenStreetMap water body, and it changed. "
             "Reservoirs, wetlands and rivers rise and fall between years; ground that dries out grows plants and "
             "then floods again, which would otherwise look like forest loss or a burn."),
            "New built-up area: settlement in the later year, not before, with bare soil up or greenness down.",
            "Forest cleared: forest before, not forest or farmland after, NDVI down by at least 0.20.",
            "Forest to farmland: forest before, farmland after, NDVI down by at least 0.15.",
            "Burn scar: vegetated before (NDVI at least 0.3), NBR down by at least 0.20.",
            "Forest degradation: still forest, NDVI down by at least 0.10.",
            "Vegetation regrowth: not forest before, forest after, NDVI up by at least 0.15.",
            "Totals: 'forest loss' counts only land that was forest in the earlier year. New built-up areas and burn "
            "scars on farmland or other land are given separately.",
        ],
        "signal_agreement": ("How many of 5 indices show a loss: NDVI -0.10, EVI -0.08, NBR -0.10, NDMI -0.08, "
                             "BSI +0.05. A patch with 4-5 agreeing signals is 'high', 3 'medium', 0-2 'low'."),
        "min_patch_ha": MIN_PATCH_HA,
        "ring_m": RING_M,
        "limits": ("Changes are candidates for checking, not confirmed encroachment. Yearly medians smooth out "
                   "seasons but crops, fallow land, floods or a dry year can still look like loss. No field "
                   "accuracy is reported because no field-checked samples exist yet."),
    }


# ── Reading ──────────────────────────────────────────────────────────────────────

def _read_window(path: Path, bounds: tuple[float, float, float, float], ref=None):
    """Read all 5 bands for the bounds as float32. Returns (bands, transform, crs, shape)."""
    import rasterio
    from rasterio.windows import from_bounds

    with rasterio.open(path) as src:
        if ref is None:
            f = from_bounds(*bounds, transform=src.transform)
            c0, r0 = math.floor(f.col_off), math.floor(f.row_off)
            c1, r1 = math.ceil(f.col_off + f.width), math.ceil(f.row_off + f.height)
            c0, r0, c1, r1 = max(0, c0), max(0, r0), min(src.width, c1), min(src.height, r1)
            win = rasterio.windows.Window(c0, r0, max(0, c1 - c0), max(0, r1 - r0))
            data = src.read(window=win, out_dtype="float32")
            return data, src.window_transform(win), src.crs
        # Second year: read onto the exact grid of the first one.
        transform, crs, shape = ref
        if src.transform.a == transform.a and src.transform.e == transform.e and src.crs == crs:
            col = round((transform.c - src.transform.c) / src.transform.a)
            row = round((transform.f - src.transform.f) / src.transform.e)
            win = rasterio.windows.Window(col, row, shape[1], shape[0])
            data = src.read(window=win, out_dtype="float32", boundless=True, fill_value=np.nan)
            return data, transform, crs
        from rasterio.warp import Resampling, reproject
        out = np.full((src.count, *shape), np.nan, dtype=np.float32)
        for b in range(src.count):
            reproject(rasterio.band(src, b + 1), out[b], dst_transform=transform, dst_crs=crs,
                      resampling=Resampling.bilinear, dst_nodata=np.nan)
        return out, transform, crs


def _pixel_area_ha(transform, height: int) -> np.ndarray:
    """(H, 1) area of one pixel per row, in hectares (latitude-dependent)."""
    lat = transform.f + (np.arange(height) + 0.5) * transform.e
    return (abs(transform.a) * 111_320 * np.cos(np.radians(lat)) * abs(transform.e) * 110_574 / 10_000)[:, None]


# ── Classification ───────────────────────────────────────────────────────────────

_models: OrderedDict[str, Any] = OrderedDict()
_models_lock = threading.Lock()


def _model(region: str, bands: np.ndarray):
    with _models_lock:
        if region in _models:
            _models.move_to_end(region)
            return _models[region]
    clf = train_or_load(region, bands)
    with _models_lock:
        _models[region] = clf
        while len(_models) > 2:
            _models.popitem(last=False)
    return clf


def _classify(clf, bands: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Land-cover class per pixel (NODATA outside mask)."""
    out = np.full(mask.shape, NODATA, dtype=np.uint8)
    X = bands[:, mask].T
    if X.size:
        preds = np.empty(X.shape[0], dtype=np.uint8)
        step = 400_000
        for i in range(0, X.shape[0], step):
            preds[i:i + step] = clf.predict(X[i:i + step]).astype(np.uint8)
        out[mask] = preds
    return out


def _osm_water(region: str, shape_, transform) -> np.ndarray:
    """Pixels inside OpenStreetMap water bodies (lakes, reservoirs, ponds) of the region."""
    from rasterio.features import geometry_mask
    path = BOUNDARY_DIR.parent / f"{region}_layers.geojson"
    try:
        feats = json.loads(path.read_text("utf-8"))["features"]
    except Exception:
        return np.zeros(shape_, dtype=bool)
    geoms = [f["geometry"] for f in feats if f.get("properties", {}).get("layer_type") == "water"
             and f.get("geometry", {}).get("type") in ("Polygon", "MultiPolygon")]
    if not geoms:
        return np.zeros(shape_, dtype=bool)
    return geometry_mask(geoms, out_shape=shape_, transform=transform, invert=True)


def _change_map(lcb, lca, before, after, valid, osm_water) -> tuple[np.ndarray, np.ndarray]:
    """(change class per pixel, number of agreeing loss signals 0-5)."""
    drop = {k: before[i] - after[i] for i, k in enumerate(INDICES)}
    loss = {k: (-v if k == "bsi" else v) for k, v in drop.items()}  # positive = towards loss
    agree = sum((loss[k] >= t).astype(np.uint8) for k, t in LOSS_SIGNALS.items())

    out = np.zeros(valid.shape, dtype=np.uint8)
    was_forest, now_forest = lcb == FOREST, lca == FOREST
    rules = [  # lowest priority first; later rules overwrite earlier ones
        (6, ~was_forest & now_forest & (loss["ndvi"] <= -0.15)),
        (1, was_forest & now_forest & (loss["ndvi"] >= 0.10)),
        (5, (before[0] >= 0.3) & (loss["nbr"] >= 0.20)),
        (3, was_forest & (lca == AGRI) & (loss["ndvi"] >= 0.15)),
        (2, was_forest & ~now_forest & (lca != AGRI) & (lca != WATER) & (loss["ndvi"] >= 0.20)),
        (4, (lcb != BUILT) & (lca == BUILT) & ((loss["bsi"] >= 0.05) | (loss["ndvi"] >= 0.10))),
    ]
    for cls, m in rules:
        out[m] = cls

    # Water in either year (plus a 1-pixel margin for mixed shoreline pixels): any change there is a
    # water-level change, not forest loss.
    water = (lcb == WATER) | (lca == WATER) | (before[0] < WATER_NDVI) | (after[0] < WATER_NDVI) | osm_water
    water = ndimage.binary_dilation(water & valid, structure=np.ones((3, 3)))
    changed = (out != 0) | (np.abs(loss["ndvi"]) >= 0.15)
    out[water & ~changed] = 0
    out[water & changed] = WATER_CHANGE
    out[~valid] = NODATA
    return out, np.where(valid, agree, 0).astype(np.uint8)


# ── Patches ──────────────────────────────────────────────────────────────────────

def _confidence(agreement: float) -> str:
    return "high" if agreement >= 3.5 else "medium" if agreement >= 2.5 else "low"


def _patches(change, agree, inside, px_ha, lcb, lca, before, after, transform) -> list[dict]:
    from rasterio.features import shapes
    from shapely.geometry import MultiPolygon, mapping, shape

    feats: list[dict] = []
    area_grid = np.broadcast_to(px_ha, change.shape)
    rows, cols = np.indices(change.shape)
    for cls in range(1, len(CHANGE_CLASSES)):
        key, label, color, is_loss = CHANGE_CLASSES[cls]
        mask = change == cls
        if not mask.any():
            continue
        lab, n = ndimage.label(mask, structure=np.ones((3, 3)))
        flat = lab.ravel()
        w = lambda arr: np.bincount(flat, weights=np.asarray(arr, dtype=np.float64).ravel(), minlength=n + 1)  # noqa: E731
        area = w(area_grid)
        keep = np.flatnonzero(area >= MIN_PATCH_HA)
        keep = keep[keep > 0]
        if not keep.size:
            continue
        count = np.bincount(flat, minlength=n + 1)
        s_in = w(inside)
        s_agree = w(agree)
        s_row, s_col = w(rows), w(cols)
        s_dndvi = w(np.nan_to_num(after[0] - before[0]))
        s_dnbr = w(np.nan_to_num(after[2] - before[2]))
        s_dbsi = w(np.nan_to_num(after[4] - before[4]))
        s_ndvi_b, s_ndvi_a = w(np.nan_to_num(before[0])), w(np.nan_to_num(after[0]))
        lc_b = np.stack([w(lcb == c) for c in range(len(CLASS_NAMES))])
        lc_a = np.stack([w(lca == c) for c in range(len(CLASS_NAMES))])

        kept = np.zeros(n + 1, dtype=bool)
        kept[keep] = True
        poly_parts: dict[int, list] = {}
        sub = np.where(kept[lab], lab, 0).astype(np.int32)
        for geom, val in shapes(sub, mask=sub > 0, transform=transform, connectivity=8):
            poly_parts.setdefault(int(val), []).append(shape(geom))

        for i in keep:
            parts = poly_parts.get(int(i))
            if not parts:
                continue
            g = parts[0] if len(parts) == 1 else MultiPolygon(parts)
            g = g.simplify(SIMPLIFY_DEG, preserve_topology=True)
            c = count[i]
            r, cc = s_row[i] / c, s_col[i] / c
            lon, lat = transform * (cc + 0.5, r + 0.5)
            inside_share = s_in[i] / c
            agreement = s_agree[i] / c
            feats.append({
                "type": "Feature",
                "geometry": _round_geom(mapping(g)),
                "properties": {
                    "class": key, "label": label, "color": color, "is_loss": is_loss,
                    "area_ha": round(float(area[i]), 2),
                    "pixels": int(c),
                    "lat": round(lat, 5), "lon": round(lon, 5),
                    "zone": "inside" if inside_share >= 0.5 else "ring",
                    "inside_pct": round(inside_share * 100),
                    "agreement": round(float(agreement), 1),
                    "confidence": _confidence(agreement) if is_loss else None,
                    "ndvi_before": round(s_ndvi_b[i] / c, 3), "ndvi_after": round(s_ndvi_a[i] / c, 3),
                    "d_ndvi": round(s_dndvi[i] / c, 3), "d_nbr": round(s_dnbr[i] / c, 3), "d_bsi": round(s_dbsi[i] / c, 3),
                    "was_forest": int(lc_b[:, i].argmax()) == FOREST,
                    "lc_before": CLASS_NAMES[int(lc_b[:, i].argmax())],
                    "lc_after": CLASS_NAMES[int(lc_a[:, i].argmax())],
                },
            })
    feats.sort(key=lambda f: -f["properties"]["area_ha"])
    for n_, f in enumerate(feats, 1):
        f["properties"]["id"] = f"P{n_:04d}"
    return feats


def _round_geom(g: dict) -> dict:
    def r(c):
        return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [r(x) for x in c]
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


# ── Analysis ─────────────────────────────────────────────────────────────────────

def _cache_key(region: str, before: int, after: int) -> str:
    from backend.services.rf_classifier import _model_path
    parts = [ALGO_VERSION, region, before, after]
    # Every year's file counts: the water check uses all of them.
    for p in (*(_raster(region, y) for y in sorted(_rasters()[region])), BOUNDARY_DIR / f"{region}_boundary.geojson",
              BOUNDARY_DIR.parent / f"{region}_layers.geojson", _model_path(region)):
        st = p.stat() if p.exists() else None
        parts += [p.name, st.st_size if st else 0, int(st.st_mtime) if st else 0]
    return f"{region}_{before}_{after}_" + hashlib.sha1("|".join(map(str, parts)).encode()).hexdigest()[:12]


_mem: OrderedDict[str, bytes] = OrderedDict()
_mem_lock = threading.Lock()
_key_locks: dict[str, threading.Lock] = {}


def _key_lock(key: str) -> threading.Lock:
    with _mem_lock:
        return _key_locks.setdefault(key, threading.Lock())


def analyse_json(region: str, before: int, after: int) -> bytes:
    """The analysis as ready-made JSON (memory, then disk, then computed).
    The same pair asked for twice at once is computed only once."""
    if before >= after:
        raise ValueError("The 'before' year must be earlier than the 'after' year.")
    key = _cache_key(region, before, after)
    with _mem_lock:
        if key in _mem:
            _mem.move_to_end(key)
            return _mem[key]
    with _key_lock(key):
        with _mem_lock:
            if key in _mem:
                return _mem[key]
        path = CACHE_DIR / f"{key}.json"
        body = path.read_bytes() if path.exists() else None
        if body is None:
            body = json.dumps(_compute(region, before, after, key), separators=(",", ":")).encode()
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(body)
            tmp.replace(path)
        with _mem_lock:
            _mem[key] = body
            while len(_mem) > 12:
                _mem.popitem(last=False)
        return body


_gz: OrderedDict[str, bytes] = OrderedDict()


def analyse_gzip(region: str, before: int, after: int) -> bytes:
    """Gzip-compressed analysis JSON, compressed once and kept in memory."""
    import gzip
    body = analyse_json(region, before, after)
    k = _cache_key(region, before, after)
    with _mem_lock:
        if k in _gz:
            _gz.move_to_end(k)
            return _gz[k]
    gz = gzip.compress(body, compresslevel=6)
    with _mem_lock:
        _gz[k] = gz
        while len(_gz) > 12:
            _gz.popitem(last=False)
    return gz


def analyse(region: str, before: int, after: int) -> dict:
    return json.loads(analyse_json(region, before, after))


def _median(values) -> float | None:
    return float(np.median(values)) if values.size else None


def _one_year_dip(medians: dict[int, float | None], pair: tuple[int, int]) -> str | None:
    """A warning when a compared year was clearly less green than the image years just before AND just after it.
    Forest that was really cleared does not come back within a year or two."""
    years = sorted(y for y, v in medians.items() if v is not None)
    for y in pair:
        i = years.index(y) if y in years else 0
        if not 0 < i < len(years) - 1:
            continue
        prev, nxt = years[i - 1], years[i + 1]
        if min(medians[prev], medians[nxt]) - medians[y] >= DIP_NDVI:
            return (f"In {y} the whole area was less green (middle NDVI {medians[y]:.2f}) than in {prev} ({medians[prev]:.2f}) "
                    f"and {nxt} ({medians[nxt]:.2f}). Large changes that involve {y} are probably a one-year dip, for example a "
                    f"dry year or hazy images, and not lost forest. Compare other years as well.")
    return None


def _compute(region: str, before_year: int, after_year: int, key: str) -> dict:
    from rasterio.features import geometry_mask

    t0 = time.perf_counter()
    geom, ring_geom, reserve_ha = _geometries(region)
    before, transform, crs = _read_window(_raster(region, before_year), ring_geom.bounds)
    if before.shape[1] == 0 or before.shape[2] == 0:
        raise ImageryUnavailable("The satellite composite does not cover this reserve.")
    shape_ = before.shape[1:]
    after, _, _ = _read_window(_raster(region, after_year), ring_geom.bounds, ref=(transform, crs, shape_))
    if before.shape[0] < 5 or after.shape[0] < 5:
        raise ImageryUnavailable("The composites must contain NDVI, EVI, NBR, NDMI and BSI bands.")

    inside = geometry_mask([geom.__geo_interface__], out_shape=shape_, transform=transform, invert=True)
    in_ring = geometry_mask([ring_geom.__geo_interface__], out_shape=shape_, transform=transform, invert=True)
    area_mask = inside | in_ring
    valid = area_mask & np.isfinite(before).all(axis=0) & np.isfinite(after).all(axis=0)
    px_ha = _pixel_area_ha(transform, shape_[0])
    t_read = time.perf_counter()

    clf = _model(region, before)
    lcb = _classify(clf, before, valid)
    lca = _classify(clf, after, valid)
    t_rf = time.perf_counter()

    # Water seen in any year we have images for (reservoirs can be dry in both compared years).
    water_ref = _osm_water(region, shape_, transform)
    medians = {y: _median(b[0][inside & np.isfinite(b[0])]) for y, b in ((before_year, before), (after_year, after))}
    for y in sorted(_rasters()[region]):
        if y in (before_year, after_year):
            continue
        other, _, _ = _read_window(_raster(region, y), ring_geom.bounds, ref=(transform, crs, shape_))
        with np.errstate(invalid="ignore"):
            water_ref |= other[0] < WATER_NDVI
        medians[y] = _median(other[0][inside & np.isfinite(other[0])])
        del other
    change, agree = _change_map(lcb, lca, before, after, valid, water_ref)
    features = _patches(change, agree, inside, px_ha, lcb, lca, before, after, transform)
    t_patch = time.perf_counter()

    area_grid = np.broadcast_to(px_ha, shape_)
    ha = lambda m: float(area_grid[m].sum())  # noqa: E731
    v_in, v_ring = valid & inside, valid & ~inside
    inside_ha = ha(inside)

    was_forest = lcb == FOREST
    is_loss_px = np.isin(change, [i for i, c in enumerate(CHANGE_CLASSES) if c[3]])
    loss_px, other_px = is_loss_px & was_forest, is_loss_px & ~was_forest
    classes = []
    for i, (k, label, color, is_loss) in enumerate(CHANGE_CLASSES):
        if i == 0:
            continue
        pf = [f for f in features if f["properties"]["class"] == k]
        classes.append({
            "key": k, "label": label, "color": color, "is_loss": is_loss,
            "pixel_area_inside_ha": round(ha(v_in & (change == i)), 1),
            "pixel_area_ring_ha": round(ha(v_ring & (change == i)), 1),
            "forest_inside_ha": round(ha(v_in & (change == i) & was_forest), 1),
            "patches_inside": sum(f["properties"]["zone"] == "inside" for f in pf),
            "patches_ring": sum(f["properties"]["zone"] == "ring" for f in pf),
            "patch_area_inside_ha": round(sum(f["properties"]["area_ha"] for f in pf if f["properties"]["zone"] == "inside"), 1),
            "patch_area_ring_ha": round(sum(f["properties"]["area_ha"] for f in pf if f["properties"]["zone"] == "ring"), 1),
        })

    n_cls = len(CLASS_NAMES)
    trans = np.zeros((n_cls, n_cls))
    sel = v_in
    np.add.at(trans, (lcb[sel].astype(int), lca[sel].astype(int)), area_grid[sel])
    land_cover = [{
        "class": name, "color": LC_COLORS[name],
        "before_ha": round(float(trans[i].sum()), 1), "after_ha": round(float(trans[:, i].sum()), 1),
    } for i, name in enumerate(CLASS_NAMES)]

    def med(arr, m):
        vals = arr[m]
        return round(float(np.median(vals)), 3) if vals.size else None

    index_stats = {k: {"before": med(before[i], v_in), "after": med(after[i], v_in)} for i, k in enumerate(INDICES)}

    # Save class maps for the map tiles and point lookups.
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(CACHE_DIR / f"{key}.npz", lc_before=lcb, lc_after=lca, change=change,
                        transform=np.array(transform)[:6], height=shape_[0], width=shape_[1])

    loss_patches = [f["properties"] for f in features if f["properties"]["is_loss"] and f["properties"]["was_forest"]]
    oob = getattr(clf, "oob_score_", None)
    n_train = None
    try:
        from backend.services.rf_classifier import _sample_path
        y = np.load(_sample_path(region))["y"]
        n_train = {CLASS_NAMES[c]: int((y == c).sum()) for c in range(n_cls)}
    except Exception:
        pass

    logger.info("encroachment %s %s-%s: read %.1fs, classify %.1fs, patches %.1fs, %d patches",
                region, before_year, after_year, t_read - t0, t_rf - t_read, t_patch - t_rf, len(features))
    return {
        "region": region,
        "version": key,  # changes with the data or method; used to version the class-map tiles
        "warning": _one_year_dip(medians, (before_year, after_year)),
        "before": _year_info(region, before_year),
        "after": _year_info(region, after_year),
        "computed_at": datetime.now().isoformat(timespec="seconds"),
        "compute_seconds": round(time.perf_counter() - t0, 1),
        "summary": {
            "reserve_area_ha": round(reserve_ha, 1),
            "imagery_coverage_pct": round(min(100.0, inside_ha / reserve_ha * 100), 1) if reserve_ha else None,
            "clear_pixels_pct": round(ha(v_in) / inside_ha * 100, 1) if inside_ha else None,
            # Forest loss: only pixels that were forest in the before year.
            "loss_inside_ha": round(ha(v_in & loss_px), 1),
            "loss_inside_pct": round(ha(v_in & loss_px) / ha(v_in) * 100, 2) if ha(v_in) else None,
            "loss_ring_ha": round(ha(v_ring & loss_px), 1),
            "loss_patches_inside": sum(p["zone"] == "inside" for p in loss_patches),
            "loss_patches_ring": sum(p["zone"] == "ring" for p in loss_patches),
            "high_confidence_patches": sum(p["confidence"] == "high" for p in loss_patches),
            # New buildings or burns on land that was not forest.
            "other_loss_inside_ha": round(ha(v_in & other_px), 1),
            "other_loss_ring_ha": round(ha(v_ring & other_px), 1),
            "forest_before_ha": land_cover[FOREST]["before_ha"],
            "forest_after_ha": land_cover[FOREST]["after_ha"],
        },
        "classes": classes,
        "land_cover": land_cover,
        "transitions_ha": [[round(float(v), 1) for v in row] for row in trans],
        "land_cover_classes": list(CLASS_NAMES),
        "index_medians": index_stats,
        "model": {
            "type": "Random Forest (scikit-learn)",
            "training_labels": "ESA WorldCover 2021 v200",
            "training_samples": n_train,
            "oob_agreement": round(float(oob), 3) if oob is not None else None,
        },
        "method": method(),
        "features": {"type": "FeatureCollection", "features": features},
    }


# ── Class maps and point lookup ──────────────────────────────────────────────────

_maps: OrderedDict[str, dict] = OrderedDict()


def class_maps(region: str, before: int, after: int) -> dict | None:
    """Saved class maps of an analysed pair, or None if it has not been analysed yet."""
    key = _cache_key(region, before, after)
    with _mem_lock:
        if key in _maps:
            _maps.move_to_end(key)
            return _maps[key]
    path = CACHE_DIR / f"{key}.npz"
    if not path.exists():
        return None
    from affine import Affine
    with np.load(path) as z:
        m = {k: z[k] for k in ("lc_before", "lc_after", "change")}
        m["transform"] = Affine(*z["transform"].tolist())
    m["key"] = key
    with _mem_lock:
        _maps[key] = m
        while len(_maps) > 6:
            _maps.popitem(last=False)
    return m


def point(region: str, before: int, after: int, lat: float, lon: float) -> dict:
    """Measured values of the pixel at (lat, lon) in both years."""
    from shapely.geometry import Point

    from backend.services.encroachment_tiles import read_pixel

    vals = {}
    for label, year in (("before", before), ("after", after)):
        v = read_pixel(_raster(region, year), lon, lat)
        vals[label] = None if v is None else {k: (round(float(x), 3) if np.isfinite(x) else None) for k, x in zip(INDICES, v)}
    out: dict[str, Any] = {"lat": round(lat, 5), "lon": round(lon, 5), "before": vals["before"], "after": vals["after"]}
    geom, _, _ = _geometries(region)
    out["inside_reserve"] = bool(geom.contains(Point(lon, lat)))
    m = class_maps(region, before, after)
    if m is not None:
        col, row = ~m["transform"] * (lon, lat)
        r, c = int(math.floor(row)), int(math.floor(col))
        if 0 <= r < m["change"].shape[0] and 0 <= c < m["change"].shape[1]:
            lb, la, ch = int(m["lc_before"][r, c]), int(m["lc_after"][r, c]), int(m["change"][r, c])
            out["lc_before"] = CLASS_NAMES[lb] if lb != NODATA else None
            out["lc_after"] = CLASS_NAMES[la] if la != NODATA else None
            out["change"] = CHANGE_CLASSES[ch][1] if ch != NODATA else None
    return out


def warm_cache() -> None:
    """Analyse the first and last year of every region in the background, so the page opens fast."""
    for r in regions():
        ys = [y["year"] for y in r["years"]]
        try:
            analyse_json(r["id"], ys[0], ys[-1])
            from backend.services.encroachment_tiles import warm
            warm(r["id"], ys)
        except Exception as e:
            logger.warning("encroachment warm-up %s failed: %s", r["id"], e)
