"""Build the site's map files from real sources only.

- Boundaries and map features: OpenStreetMap via the Overpass API (ODbL).
- Areas: computed from the polygons.  Elevation range: SRTM.  Peak fire months: NASA FIRMS archive.
Areas with no boundary in OpenStreetMap get a plain rectangle labelled "study area".
SRTM and FIRMS files are read from the research repo (../data/raw).  Run: python scripts/data/fetch_real_geodata.py
"""
import json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from rasterio.mask import mask as raster_mask
from shapely.geometry import LineString, Point, Polygon, box, mapping
from shapely.ops import polygonize, unary_union
from shapely import contains_xy

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
RAW = ROOT.parent / "data" / "raw"
OSM_DATE = time.strftime("%Y-%m-%d")

# name, state, and either OSM elements (kind, id) or a study rectangle (lat_min, lat_max, lon_min, lon_max)
REGIONS = {
    "corbett": {"name": "Jim Corbett National Park", "state": "Uttarakhand",
                "park": ("relation", 16831555), "reserve": ("way", 682980216), "reserve_name": "Corbett Tiger Reserve"},
    "similipal": {"name": "Simlipal National Park", "state": "Odisha",
                  "park": ("relation", 19289292), "reserve": ("way", 71890925), "reserve_name": "Similipal Tiger Reserve"},
    "jyotikuchi": {"name": "Jyotikuchi study area", "state": "Assam", "rect": (26.05, 26.28, 91.65, 91.88)},
    "laisong": {"name": "Laisong study area", "state": "Assam", "rect": (25.75, 25.95, 92.81, 93.01)},
    "kukrail": {"name": "Kukrail study area", "state": "Uttar Pradesh", "rect": (26.87, 26.94, 80.95, 81.02)},
}


def overpass(q):
    for attempt in range(4):
        try:
            req = urllib.request.Request("https://overpass-api.de/api/interpreter",
                                         data=urllib.parse.urlencode({"data": q}).encode(),
                                         headers={"User-Agent": "wildfire-dashboard/1.0"})
            return json.loads(urllib.request.urlopen(req, timeout=180).read())["elements"]
        except Exception as e:
            print("  retry:", e)
            time.sleep(20 * (attempt + 1))
    sys.exit("Overpass unavailable; nothing was written for this step")


def polygon_of(kind, osm_id):
    el = overpass(f"[out:json][timeout:120];{kind}({osm_id});out geom;")[0]
    ways = [el] if kind == "way" else [m for m in el["members"] if m["type"] == "way" and m.get("role") != "inner"]
    lines = [LineString([(p["lon"], p["lat"]) for p in w["geometry"]]) for w in ways]
    return unary_union(list(polygonize(unary_union(lines)))).simplify(0.0005)


def area_sq_km(geom):
    # Equal-area (sinusoidal) projection on a sphere; accurate to well under 1% at this size.
    from shapely.ops import transform
    def project(lon, lat):
        lat_r = np.radians(lat)
        return 6371.0088 * np.radians(lon) * np.cos(lat_r), 6371.0088 * lat_r
    return round(transform(project, geom).area, 1)


def elevation_range(geom):
    with rasterio.open(RAW / "srtm_india.tif") as src:
        arr, _ = raster_mask(src, [mapping(geom)], crop=True, filled=False)
    return int(arr.min()), int(arr.max())


def load_fires():
    frames = [pd.read_csv(p, usecols=["latitude", "longitude", "acq_date", "acq_time", "type"])
              for p in (RAW / "filtered_2018_2025.csv", RAW / "filtered_2024_2026.csv") if p.exists()]
    df = pd.concat(frames)  # vegetation fires only, counted once, as in build_fire_history.py
    return df[df["type"] == 0].drop_duplicates(["latitude", "longitude", "acq_date", "acq_time"])


def fire_stats(geom, fires):
    w, s, e, n = geom.bounds
    near = fires[fires.latitude.between(s, n) & fires.longitude.between(w, e)]
    inside = near[contains_xy(geom, near.longitude.to_numpy(), near.latitude.to_numpy())]
    if inside.empty:
        return {"detections": 0, "peak_months": [], "years": ""}
    dates = pd.to_datetime(inside.acq_date)
    top = dates.dt.month.value_counts().head(3).index.tolist()
    return {"detections": int(len(inside)), "peak_months": sorted(int(m) for m in top),
            "years": f"{dates.dt.year.min()}-{dates.dt.year.max()}"}


def feature(geom, props):
    return {"type": "Feature", "properties": props, "geometry": mapping(geom)}


def write(path, features, **extra):
    path.write_text(json.dumps({"type": "FeatureCollection", **extra, "features": features}, ensure_ascii=False), encoding="utf-8")


# (layer_type, category, overpass filter, max features)
LAYERS = [
    ("water", "river", '["waterway"="river"]["name"]', 40),
    ("water", "waterbody", '["natural"="water"]["name"]', 20),
    ("road", None, '["highway"~"^(primary|secondary|tertiary|track)$"]["name"]', 40),
    ("watchtower", None, '["man_made"="tower"]["tower:type"="observation"]', 20),
    ("office", None, '["office"~"forestry|government"]["name"]', 20),
    ("office", None, '["amenity"~"police|ranger_station"]["name"]', 15),
    ("landmark", None, '["tourism"~"museum|information|attraction"]["name"]', 20),
    ("building", "village", '["place"~"^(town|village)$"]["name"]', 40),
]


def layer_features(bbox):
    s, w, n, e = bbox
    q = "".join(f"nwr{flt}({s},{w},{n},{e});" for _, _, flt, _ in LAYERS)
    elements = overpass(f"[out:json][timeout:170];({q});out geom;")
    counts, out = {}, []
    for el in elements:
        t = el.get("tags", {})
        for i, (layer, category, flt, limit) in enumerate(LAYERS):
            conds = [c.strip('"') for c in flt.strip("[]").split("][")]
            def ok(c):
                if '"~"' in c:
                    k, v = c.split('"~"'); return bool(re.search(v, t.get(k, "")))
                if '"="' in c:
                    k, v = c.split('"="'); return t.get(k) == v
                return c in t
            if not all(ok(c) for c in conds):
                continue
            if counts.get(i, 0) >= limit:
                break
            if el["type"] == "node":
                geom = Point(el["lon"], el["lat"])
            elif el["type"] == "way" and el.get("geometry"):
                pts = [(p["lon"], p["lat"]) for p in el["geometry"]]
                closed = len(pts) > 3 and pts[0] == pts[-1]
                geom = Polygon(pts).simplify(0.0003) if closed else LineString(pts).simplify(0.0003)
                if layer in ("watchtower", "office", "landmark", "building"):
                    geom = geom.centroid
            else:
                break  # relations are skipped
            counts[i] = counts.get(i, 0) + 1
            out.append(feature(geom, {"layer_type": layer, "name": t.get("name", "Watch tower"),
                                      **({"category": category} if category else {}),
                                      "source": "OpenStreetMap", "osm_id": el["id"]}))
            break
    return out


def main():
    fires = load_fires()
    reserves, fence, summary = [], [], {}
    for rid, cfg in REGIONS.items():
        print("==", rid)
        official = "park" in cfg
        if official:
            geom = polygon_of(*cfg["park"])
            source = f"OpenStreetMap {cfg['park'][0]} {cfg['park'][1]} (downloaded {OSM_DATE})"
        else:
            lat0, lat1, lon0, lon1 = cfg["rect"]
            geom = box(lon0, lat0, lon1, lat1)
            source = "Approximate study rectangle - not an official boundary (none in OpenStreetMap)"
        lo, hi = elevation_range(geom)
        info = {"name": cfg["name"], "state": cfg["state"], "official_boundary": official, "source": source,
                "area_sq_km": area_sq_km(geom), "elevation_min_m": lo, "elevation_max_m": hi,
                "fires": fire_stats(geom, fires),
                "bounds": [round(v, 4) for v in geom.bounds],
                # The point the fire-risk model scores for this reserve: always inside the outline.
                "score_point": [round(geom.representative_point().y, 3), round(geom.representative_point().x, 3)]}
        summary[rid] = info
        print("  ", {k: info[k] for k in ("area_sq_km", "elevation_min_m", "elevation_max_m", "fires")})
        props = {"id": rid, "name": cfg["name"], "state": cfg["state"], "area": f"{info['area_sq_km']} km²",
                 "type": "boundary" if official else "study_area", "description": source}
        write(PUBLIC / "gis" / "boundaries" / f"{rid}_boundary.geojson",
              [feature(geom, {**props, "layer_type": "boundary"})], name=cfg["name"],
              center=[round(geom.centroid.y, 4), round(geom.centroid.x, 4)])
        reserves.append(feature(geom, props))
        if official:
            outer = polygon_of(*cfg["reserve"])
            for zone_type, zname, g in (("core_zone", cfg["name"], geom), ("buffer_zone", cfg["reserve_name"], outer)):
                fence.append(feature(g, {"region_id": rid, "zone_type": zone_type, "name": zname,
                                         "area_sqkm": area_sq_km(g), "description": "Boundary from OpenStreetMap"}))
        w, s, e, n = (outer if official else geom).bounds
        feats = layer_features((s, w, n, e))
        print("   map features:", len(feats))
        write(PUBLIC / "gis" / f"{rid}_layers.geojson", feats, name=f"{cfg['name']} map layers (OpenStreetMap)")
        time.sleep(5)
    write(PUBLIC / "forestReserves.geojson", reserves)
    write(PUBLIC / "gis" / "geo_fence_zones.geojson", fence)
    for out in (ROOT / "data" / "regions.json", ROOT / "frontend" / "src" / "lib" / "regions.data.json"):
        out.write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
