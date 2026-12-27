"""Lakes and reservoirs of 0.05 km2 or more in and around the five reserves, from OpenStreetMap (Overpass).

Writes data/water_areas.geojson, which "Check a point" uses to say that a spot is water (services/water_mask.py).
Rarely needed. Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe scripts/data/fetch_water.py
"""
import json
import time
from datetime import date
from pathlib import Path

import requests
from shapely.geometry import LineString, mapping
from shapely.ops import polygonize, unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "water_areas.geojson"
SERVERS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")
AROUND = 0.1  # degrees added on every side of a reserve
MIN_KM2 = 0.05


def overpass(query: str) -> list[dict]:
    for attempt in range(6):
        try:
            r = requests.post(SERVERS[attempt % 2], data={"data": query}, timeout=90, headers={"User-Agent": "water-areas-script/1.0"})
            if r.status_code == 200:
                return r.json()["elements"]
            print("  Overpass answered", r.status_code)
        except (requests.RequestException, ValueError) as e:
            print("  Overpass:", type(e).__name__)
        time.sleep(8)
    raise SystemExit("Overpass is not available; nothing was written.")


def shape_of(el: dict):
    """Polygon of a way, or of a multipolygon relation without its islands."""
    def rings(ways):
        lines = [LineString([(p["lon"], p["lat"]) for p in w["geometry"]]) for w in ways if len(w.get("geometry") or []) > 1]
        return unary_union(list(polygonize(unary_union(lines)))) if lines else None
    if el["type"] == "way":
        return rings([el])
    members = [m for m in el.get("members", []) if m["type"] == "way"]
    outer = rings([m for m in members if m.get("role") != "inner"])
    inner = rings([m for m in members if m.get("role") == "inner"])
    return outer.difference(inner) if outer is not None and inner is not None else outer


def main() -> None:
    regions = json.loads((ROOT / "data" / "regions.json").read_text(encoding="utf-8"))
    found = {}
    for rid, r in regions.items():
        w, s, e, n = r["bounds"]
        box = f"({s - AROUND},{w - AROUND},{n + AROUND},{e + AROUND})"
        for el in overpass(f'[out:json][timeout:80];(way["natural"="water"]{box};relation["natural"="water"]{box};'
                           f'way["landuse"="reservoir"]{box};relation["landuse"="reservoir"]{box};);out geom;'):
            g = shape_of(el)
            if g is None or g.is_empty or g.area * 111.3 * 111.3 * 0.9 < MIN_KM2:
                continue
            found[(el["type"], el["id"])] = {
                "type": "Feature", "geometry": mapping(g.simplify(0.0002)),
                "properties": {"osm": f"{el['type']}/{el['id']}", "name": el.get("tags", {}).get("name", ""), "near": rid}}
        print(rid, len(found), "so far")
        time.sleep(3)
    OUT.write_text(json.dumps({"type": "FeatureCollection", "source": f"OpenStreetMap contributors, downloaded {date.today()}",
                               "features": list(found.values())}, ensure_ascii=False), encoding="utf-8")
    print("Wrote", OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
