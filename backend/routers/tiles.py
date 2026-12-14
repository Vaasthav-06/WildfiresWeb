"""Heatmap image helpers (imported by heatmap.py and tile_route.py).

Each heatmap point is one 0.5 degree grid cell scored by the model. The image draws every cell as
its own square in its risk-band colour, with no blur, so no in-between values are invented.
Rows are placed in Web Mercator, the projection of the web map, so cells line up with the map.
"""
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

from wildfire_engine.config import RISK_COLOURS, RISK_TIERS

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"
# Natural Earth 1:10m mainland India: the same verified outline as the research paper's study domain.
GEOJSON_PATH = DATA_DIR / "india_ne10m_mainland.geojson"

# Image extent. The frontend places the image with these bounds (HEATMAP_BOUNDS in lib/risk.ts).
LAT_S, LAT_N = 4.0, 40.0
LON_W, LON_E = 64.0, 100.0
CELL_DEG = 0.5  # heatmap grid step (predictor.predict_heatmap resolution)
IMG_W = 1440    # 0.025 degree of longitude per pixel


def _merc(lat: float) -> float:
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


_Y_N, _Y_S = _merc(LAT_N), _merc(LAT_S)
IMG_H = round(IMG_W * (_Y_N - _Y_S) / math.radians(LON_E - LON_W))


def _px(lat: float, lon: float) -> tuple[float, float]:
    x = (lon - LON_W) / (LON_E - LON_W) * IMG_W
    y = (_Y_N - _merc(lat)) / (_Y_N - _Y_S) * IMG_H
    return x, y


def _hex_rgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


_BANDS = [(lo * 100, _hex_rgb(RISK_COLOURS[name])) for name, (lo, _hi) in RISK_TIERS.items()]


def risk_rgb(risk: float) -> tuple[int, int, int]:
    """Colour of the band that holds `risk` (0-100)."""
    colour = _BANDS[0][1]
    for lo, rgb in _BANDS:
        if risk >= lo:
            colour = rgb
    return colour


_heatmap_image: bytes | None = None
_india_mask: Image.Image | None = None


def _build_mask() -> Image.Image:
    global _india_mask
    if _india_mask is not None:
        return _india_mask
    geojson = json.loads(GEOJSON_PATH.read_text(encoding="utf-8"))
    m = Image.new("L", (IMG_W, IMG_H), 0)
    d = ImageDraw.Draw(m)
    for f in geojson["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            for i, ring in enumerate(poly):  # ring 0 is the outline, the rest are holes
                d.polygon([_px(lat, lon) for lon, lat in ring], fill=255 if i == 0 else 0)
    _india_mask = m
    return m


def invalidate_cache():
    global _heatmap_image
    _heatmap_image = None


def generate_heatmap_image(points: list[dict]) -> bytes:
    global _heatmap_image
    if _heatmap_image is not None:
        return _heatmap_image

    img = Image.new("RGBA", (IMG_W, IMG_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    h = CELL_DEG / 2
    for p in points:
        x0, y0 = _px(p["lat"] + h, p["lon"] - h)
        x1, y1 = _px(p["lat"] - h, p["lon"] + h)
        draw.rectangle([round(x0), round(y0), round(x1) - 1, round(y1) - 1], fill=(*risk_rgb(p["risk"]), 255))

    result = Image.new("RGBA", (IMG_W, IMG_H), (0, 0, 0, 0))
    result.paste(img, mask=_build_mask())

    buf = io.BytesIO()
    result.save(buf, format="PNG", optimize=True)
    _heatmap_image = buf.getvalue()
    return _heatmap_image
