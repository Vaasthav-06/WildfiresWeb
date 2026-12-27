"""Save the Land Cover Change results as static files the website can serve by itself.

The deployed server has neither the 2 GB of Sentinel-2 composites nor the memory to analyse them, so
this runs here, on a computer that has data/imagery, and writes to frontend/public/landcover/:
  regions.json                     reserves, years, colour scales, method
  <region>/bounds.json             corner coordinates of that reserve's map images
  <region>/<before>-<after>.json   analysis of the pair (the page builds the downloads from it)
  <region>/img/*.png               one map image per layer (Web Mercator)

Usage: python scripts/data/export_landcover_static.py [--json-only]
--json-only rewrites the analyses and the method text and keeps the map images (when no class or image changed).
"""
import io
import json
import math
import shutil
import sys
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from PIL import Image  # noqa: E402

from backend.services import encroachment as enc  # noqa: E402
from backend.services import encroachment_tiles as tiles  # noqa: E402

OUT = ROOT / "frontend" / "public" / "landcover"
MAX_PX = 2048   # widest side of a map image
MAX_ZOOM = 13   # about the 20 m pixel size of the imagery


def tile_range(bbox, z):
    w, s, e, n = bbox
    size = 2 ** z
    x = lambda lon: int((lon + 180) / 360 * size)  # noqa: E731
    y = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size)  # noqa: E731
    return x(w), x(e), y(n), y(s)


def grid_for(bbox):
    """Deepest zoom at which the reserve's tiles fit in MAX_PX."""
    for z in range(MAX_ZOOM, 0, -1):
        x0, x1, y0, y1 = tile_range(bbox, z)
        if max(x1 - x0 + 1, y1 - y0 + 1) * 256 <= MAX_PX:
            return z, x0, x1, y0, y1


def lonlat_bounds(z, x0, x1, y0, y1):
    size = 2 ** z
    lon = lambda x: x / size * 360 - 180  # noqa: E731
    lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / size))))  # noqa: E731
    return [[lat(y1 + 1), lon(x0)], [lat(y0), lon(x1 + 1)]]


def stitch(grid, render, path, colours=128):
    z, x0, x1, y0, y1 = grid
    img = Image.new("RGBA", ((x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            img.paste(Image.open(io.BytesIO(render(z, x, y))).convert("RGBA"), ((x - x0) * 256, (y - y0) * 256))
    img.quantize(colours, method=Image.Quantize.FASTOCTREE).save(path, optimize=True)


def json_only():
    for r in (regions := enc.regions()):
        for b, a in combinations([y["year"] for y in r["years"]], 2):
            path = OUT / r["id"] / f"{b}-{a}.json"
            if not path.parent.is_dir():
                raise SystemExit(f"{path.parent} is missing: run the full export.")
            path.write_bytes(enc.analyse_json(r["id"], b, a))
            print(r["id"], b, a, flush=True)
    meta = {"regions": regions, "legend": tiles.legend(), "method": enc.method()}
    (OUT / "regions.json").write_text(json.dumps(meta), encoding="utf-8")
    print("Done (analyses only)")


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    regions = enc.regions()
    if not regions:
        raise SystemExit("No imagery found in data/imagery.")
    meta = {"regions": regions, "legend": tiles.legend(), "method": enc.method()}
    (OUT / "regions.json").write_text(json.dumps(meta), encoding="utf-8")
    for r in regions:
        rid, years = r["id"], [y["year"] for y in r["years"]]
        d = OUT / rid
        (d / "img").mkdir(parents=True)
        grid = grid_for(r["bbox"])
        (d / "bounds.json").write_text(json.dumps(lonlat_bounds(*grid)))
        for y in years:
            for i in enc.INDICES:
                stitch(grid, lambda z, x, yy: tiles.index_tile(rid, y, i, z, x, yy), d / "img" / f"index-{y}-{i}.png")
            print(rid, y, "indices", flush=True)
        for b, a in combinations(years, 2):
            name = f"{b}-{a}"
            (d / f"{name}.json").write_bytes(enc.analyse_json(rid, b, a))
            for i in enc.INDICES:
                stitch(grid, lambda z, x, y: tiles.delta_tile(rid, b, a, i, z, x, y), d / "img" / f"delta-{name}-{i}.png")
            for kind in ("before", "after", "change"):
                stitch(grid, lambda z, x, y: tiles.class_tile(rid, b, a, kind, z, x, y), d / "img" / f"class-{name}-{kind}.png")
            print(rid, name, "analysed", flush=True)
    print("Done")


if __name__ == "__main__":
    json_only() if "--json-only" in sys.argv else main()
