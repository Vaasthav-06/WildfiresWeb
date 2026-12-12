"""Map tiles (256 px PNG, Web Mercator) for the encroachment page.

  index  - one index (NDVI, EVI, NBR, NDMI or BSI) of one year
  delta  - change of one index between two years, coloured towards loss (red) or gain (green)
  class  - land cover of either year, or the change classes, from a saved analysis

Each output pixel is placed with the exact Web Mercator latitude of its row, so tiles line up with the
basemap at every zoom. Large areas are read from overviews or decimated, and finished tiles are cached in memory.
"""
from __future__ import annotations

import math
import threading
from collections import OrderedDict
from io import BytesIO
from pathlib import Path

import numpy as np

from backend.services.encroachment import (
    CHANGE_CLASSES, INDICES, LC_COLORS, NODATA, _raster, class_maps,
)
from backend.services.rf_classifier import CLASS_NAMES

TILE = 256
MAX_READ = 512  # source pixels per side read for one tile; larger areas use overviews / decimation

# Colour scales: (value range, list of (position 0-1, hex colour))
_VEG = [(0, "#7F3B08"), (0.25, "#D8B365"), (0.5, "#F6E8C3"), (0.7, "#80CDC1"), (0.85, "#35978F"), (1, "#01665E")]
_GREEN = [(0, "#8C510A"), (0.3, "#DFC27D"), (0.5, "#F5F5F5"), (0.65, "#A6DBA0"), (0.8, "#5AAE61"), (1, "#1B7837")]
SCALES = {
    "ndvi": ((-0.1, 0.9), _GREEN),
    "evi": ((-0.1, 0.8), _GREEN),
    "nbr": ((-0.3, 0.8), _GREEN),
    "ndmi": ((-0.4, 0.6), _VEG),
    "bsi": ((-0.4, 0.3), [(0, "#1B7837"), (0.4, "#A6DBA0"), (0.55, "#F5F5F5"), (0.75, "#DFC27D"), (1, "#8C510A")]),
}
DELTA_RANGE = 0.3   # +-; colour saturates beyond this change
DELTA_FLOOR = 0.03  # smaller changes are drawn almost transparent
_DELTA = [(0, "#1A9850"), (0.35, "#A6D96A"), (0.5, "#FFFFFF"), (0.65, "#FDAE61"), (1, "#B2182B")]


def _hex(c: str) -> tuple[int, int, int]:
    return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)


def _lut(stops, alpha=215) -> np.ndarray:
    pos = np.array([p for p, _ in stops])
    rgb = np.array([_hex(c) for _, c in stops], dtype=float)
    t = np.linspace(0, 1, 256)
    out = np.empty((256, 4), dtype=np.uint8)
    for k in range(3):
        out[:, k] = np.interp(t, pos, rgb[:, k]).round()
    out[:, 3] = alpha
    return out


_LUTS = {k: _lut(stops) for k, (_, stops) in SCALES.items()}
_DELTA_LUT = _lut(_DELTA, 230)


TILE_VERSION = "2"  # bump when colours or rendering change; the page adds it to tile URLs


def legend() -> dict:
    """Colour scales, for the page's legend (same numbers as the tiles)."""
    return {
        "tile_version": TILE_VERSION,
        "index": {k: {"min": r[0], "max": r[1], "stops": s} for k, (r, s) in SCALES.items()},
        "delta": {"range": DELTA_RANGE, "floor": DELTA_FLOOR, "stops": _DELTA},
        "land_cover": [{"class": n, "color": LC_COLORS[n]} for n in CLASS_NAMES],
        "change": [{"key": k, "label": lbl, "color": c} for k, lbl, c, _ in CHANGE_CLASSES[1:]],
    }


# ── Geometry ─────────────────────────────────────────────────────────────────────

def _tile_lonlat(z: int, x: int, y: int) -> tuple[np.ndarray, np.ndarray]:
    n = 2 ** z
    f = (np.arange(TILE) + 0.5) / TILE
    lons = (x + f) / n * 360 - 180
    lats = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (y + f) / n))))
    return lons, lats


def _grid_index(transform, height: int, width: int, z: int, x: int, y: int):
    """Fractional source rows/cols of the tile's pixel centres, or None if the tile misses the raster."""
    lons, lats = _tile_lonlat(z, x, y)
    cols = (lons - transform.c) / transform.a
    rows = (lats - transform.f) / transform.e
    if cols.max() < 0 or cols.min() >= width or rows.max() < 0 or rows.min() >= height:
        return None
    return rows, cols


# ── Raster handles (rasterio datasets are not thread-safe: one per thread) ─────────

_local = threading.local()


def _ds(path: Path):
    import rasterio
    cache = getattr(_local, "ds", None)
    if cache is None:
        cache = _local.ds = {}
    src = cache.get(path)
    if src is None or src.closed:
        src = cache[path] = rasterio.open(path)
    return src


_LEVELS = (16, 4)  # in-memory reduced copies used when a tile spans many source pixels
_reduced: OrderedDict[tuple, np.ndarray] = OrderedDict()
_reduced_lock = threading.Lock()


def _block_mean(arr: np.ndarray, k: int) -> np.ndarray:
    h, w = arr.shape[0] // k * k, arr.shape[1] // k * k
    blocks = arr[:h, :w].reshape(h // k, k, w // k, k)
    with np.errstate(invalid="ignore"), __import__("warnings").catch_warnings():
        __import__("warnings").simplefilter("ignore", RuntimeWarning)
        return np.nanmean(blocks, axis=(1, 3)).astype(np.float32)


def _reduced_copy(path: Path, band: int, factor: int) -> np.ndarray:
    """Whole band averaged down by `factor` (a few MB) for zoomed-out tiles: memory, then disk, then built."""
    from rasterio.enums import Resampling

    from backend.services.encroachment import CACHE_DIR
    key = (path, band, factor)
    with _reduced_lock:
        if key in _reduced:
            _reduced.move_to_end(key)
            return _reduced[key]
    name, size, mtime = _stamp(path)
    disk = CACHE_DIR / f"reduced_{name}_{size}_{mtime}_b{band}_x{factor}.npy"
    if disk.exists():
        arr = np.load(disk)
    elif factor > _LEVELS[-1]:
        arr = _block_mean(_reduced_copy(path, band, _LEVELS[-1]), factor // _LEVELS[-1])
    else:
        src = _ds(path)
        arr = src.read(band, out_shape=(max(1, src.height // factor), max(1, src.width // factor)),
                       out_dtype="float32", resampling=Resampling.average)
    if not disk.exists():
        try:
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            np.save(disk, arr)
        except OSError:
            pass
    with _reduced_lock:
        _reduced[key] = arr
        while len(_reduced) > 24:
            _reduced.popitem(last=False)
    return arr


def _sample_raster(path: Path, bands: list[int], z: int, x: int, y: int) -> np.ndarray | None:
    """(len(bands), 256, 256) float32 values for the tile (NaN outside the raster)."""
    from rasterio.enums import Resampling
    from rasterio.windows import Window

    src = _ds(path)
    idx = _grid_index(src.transform, src.height, src.width, z, x, y)
    if idx is None:
        return None
    rows, cols = idx
    in_r = (rows >= 0) & (rows < src.height)
    in_c = (cols >= 0) & (cols < src.width)
    outside = ~(in_r[:, None] & in_c[None, :])
    # Source pixels per output pixel; zoomed out far enough -> use a reduced copy.
    step = max(np.ptp(rows), np.ptp(cols)) / TILE
    level = next((f for f in _LEVELS if step >= f), None)
    if level:
        out = np.empty((len(bands), TILE, TILE), dtype=np.float32)
        for k, b in enumerate(bands):
            red = _reduced_copy(path, b, level)
            ri = np.clip(np.floor(rows * red.shape[0] / src.height).astype(int), 0, red.shape[0] - 1)
            ci = np.clip(np.floor(cols * red.shape[1] / src.width).astype(int), 0, red.shape[1] - 1)
            out[k] = red[ri[:, None], ci[None, :]]
        out[:, outside] = np.nan
        return out
    r0, r1 = max(0, int(math.floor(rows.min()))), min(src.height, int(math.ceil(rows.max())) + 1)
    c0, c1 = max(0, int(math.floor(cols.min()))), min(src.width, int(math.ceil(cols.max())) + 1)
    h, w = r1 - r0, c1 - c0
    oh, ow = min(h, MAX_READ), min(w, MAX_READ)
    data = src.read(bands, window=Window(c0, r0, w, h), out_shape=(len(bands), oh, ow),
                    out_dtype="float32", resampling=Resampling.average if (oh < h or ow < w) else Resampling.nearest)
    ri = np.floor((rows - r0) * oh / h).astype(int)
    ci = np.floor((cols - c0) * ow / w).astype(int)
    out = data[:, np.clip(ri, 0, oh - 1)[:, None], np.clip(ci, 0, ow - 1)[None, :]]
    out[:, outside] = np.nan
    return out


def warm(region: str, years: list[int]) -> None:
    """Build the reduced NDVI copies of a region ahead of time (used by the server's warm-up)."""
    for y in years:
        for f in sorted(_LEVELS):
            _reduced_copy(_raster(region, y), 1, f)


def read_pixel(path: Path, lon: float, lat: float) -> list[float] | None:
    from rasterio.windows import Window
    src = _ds(path)
    col, row = ~src.transform * (lon, lat)
    r, c = int(math.floor(row)), int(math.floor(col))
    if not (0 <= r < src.height and 0 <= c < src.width):
        return None
    return src.read(window=Window(c, r, 1, 1), out_dtype="float32")[:, 0, 0].tolist()


# ── Rendering ────────────────────────────────────────────────────────────────────

def _png(rgba: np.ndarray) -> bytes:
    from PIL import Image
    buf = BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", compress_level=2)
    return buf.getvalue()


EMPTY = _png(np.zeros((TILE, TILE, 4), dtype=np.uint8))


def _colour(values: np.ndarray, lo: float, hi: float, lut: np.ndarray) -> np.ndarray:
    rgba = np.zeros((*values.shape, 4), dtype=np.uint8)
    ok = np.isfinite(values)
    t = np.clip((values[ok] - lo) / (hi - lo), 0, 1)
    rgba[ok] = lut[(t * 255).astype(np.uint8)]
    return rgba


_cache: OrderedDict[tuple, bytes] = OrderedDict()
_cache_lock = threading.Lock()


def _cached(key: tuple, render) -> bytes:
    with _cache_lock:
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]
    png = render()
    with _cache_lock:
        _cache[key] = png
        while len(_cache) > 2000:
            _cache.popitem(last=False)
    return png


def _stamp(path: Path) -> tuple:
    st = path.stat()
    return path.name, st.st_size, int(st.st_mtime)


def index_tile(region: str, year: int, index: str, z: int, x: int, y: int) -> bytes:
    path = _raster(region, year)
    band = INDICES.index(index) + 1

    def render():
        d = _sample_raster(path, [band], z, x, y)
        if d is None:
            return EMPTY
        (lo, hi), _ = SCALES[index]
        return _png(_colour(d[0], lo, hi, _LUTS[index]))
    return _cached(("i", _stamp(path), index, z, x, y), render)


def delta_tile(region: str, before: int, after: int, index: str, z: int, x: int, y: int) -> bytes:
    pb, pa = _raster(region, before), _raster(region, after)
    band = INDICES.index(index) + 1

    def render():
        b = _sample_raster(pb, [band], z, x, y)
        a = _sample_raster(pa, [band], z, x, y)
        if b is None or a is None:
            return EMPTY
        loss = (a[0] - b[0]) if index == "bsi" else (b[0] - a[0])  # positive = towards loss
        rgba = _colour(loss, -DELTA_RANGE, DELTA_RANGE, _DELTA_LUT)
        small = np.isfinite(loss) & (np.abs(loss) < DELTA_FLOOR)
        rgba[small, 3] = 40
        return _png(rgba)
    return _cached(("d", _stamp(pb), _stamp(pa), index, z, x, y), render)


_LC_RGBA = np.zeros((256, 4), dtype=np.uint8)
for _i, _n in enumerate(CLASS_NAMES):
    _LC_RGBA[_i] = (*_hex(LC_COLORS[_n]), 200)
_CH_RGBA = np.zeros((256, 4), dtype=np.uint8)
for _i, (_k, _l, _c, _) in enumerate(CHANGE_CLASSES):
    if _i:
        _CH_RGBA[_i] = (*_hex(_c), 235)


def class_tile(region: str, before: int, after: int, kind: str, z: int, x: int, y: int) -> bytes | None:
    """None when the pair has not been analysed yet."""
    maps = class_maps(region, before, after)
    if maps is None:
        return None
    arr = maps["change" if kind == "change" else f"lc_{kind}"]

    def render():
        idx = _grid_index(maps["transform"], arr.shape[0], arr.shape[1], z, x, y)
        if idx is None:
            return EMPTY
        rows, cols = idx
        ok = (rows >= 0) & (rows < arr.shape[0])
        okc = (cols >= 0) & (cols < arr.shape[1])
        ri = np.clip(np.floor(rows).astype(int), 0, arr.shape[0] - 1)
        ci = np.clip(np.floor(cols).astype(int), 0, arr.shape[1] - 1)
        vals = np.where(ok[:, None] & okc[None, :], arr[ri[:, None], ci[None, :]], NODATA)
        return _png((_CH_RGBA if kind == "change" else _LC_RGBA)[vals])
    return _cached(("c", maps["key"], kind, z, x, y), render)
