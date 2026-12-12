"""Build frontend/public/gis/fire_history/ (index.json + one points file per region): past NASA FIRMS fires for every GIS geo-fence.

Reads the research repo's FIRMS VIIRS S-NPP archive (../data/raw/filtered_*.csv, read only), keeps
vegetation fires (type 0), removes duplicates between the two files, and keeps every detection that
is inside a fence or inside its watch ring (same fences and ring as backend/services/geofence_live.py).

Run from WILDFIRE_WEB:  $env:PYTHONPATH="."; venv\\Scripts\\python.exe scripts/data/build_fire_history.py
"""

import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
from shapely import contains_xy

from backend.services import geofence_live as gl

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT.parent / "data" / "raw"
OUT = ROOT / "frontend" / "public" / "gis" / "fire_history"
FILES = ("filtered_2018_2025.csv", "filtered_2024_2026.csv")
COLS = ["latitude", "longitude", "acq_date", "acq_time", "confidence", "frp", "daynight", "type"]


def load() -> pd.DataFrame:
    frames = [pd.read_csv(RAW / f, usecols=COLS) for f in FILES if (RAW / f).exists()]
    df = pd.concat(frames, ignore_index=True)
    df = df[df["type"] == 0]
    return df.drop_duplicates(subset=["latitude", "longitude", "acq_date", "acq_time"])


def main():
    df = load()
    regions = {}
    for r in gl.fences()["regions"]:
        w, s, e, n = r["bbox"]
        near = df[df.latitude.between(s, n) & df.longitude.between(w, e)].copy()
        fwd = r["fwd"]
        x, y = fwd(near.longitude.to_numpy(), near.latitude.to_numpy())
        inside = contains_xy(r["union_km"], x, y)
        in_ring = contains_xy(r["ring"], near.longitude.to_numpy(), near.latitude.to_numpy()) & ~inside
        near["status"] = np.where(inside, "inside", np.where(in_ring, "ring", ""))
        near = near[near.status != ""].sort_values(["acq_date", "acq_time"])
        dates = pd.to_datetime(near.acq_date)
        monthly = {}
        for st in ("inside", "ring"):
            sub = dates[near.status == st]
            grid = sub.groupby([sub.dt.year, sub.dt.month]).size()
            monthly[st] = {f"{y}-{m:02d}": int(c) for (y, m), c in grid.items()}
        points = [[round(a, 5), round(b, 5), d, int(t), str(c)[:1], round(float(f), 2), st[0]]
                  for a, b, d, t, c, f, st in zip(near.latitude, near.longitude, near.acq_date, near.acq_time,
                                                  near.confidence, near.frp, near.status)]
        regions[r["id"]] = {"inside": int((near.status == "inside").sum()),
                            "ring": int((near.status == "ring").sum()),
                            "monthly": monthly, "points": points}
        print(r["id"], regions[r["id"]]["inside"], "inside,", regions[r["id"]]["ring"], "in ring")
    OUT.mkdir(parents=True, exist_ok=True)
    index = {
        "source": "NASA FIRMS VIIRS S-NPP 375 m archive (standard + NRT), vegetation fires only (type 0)",
        "first_date": str(df.acq_date.min()), "last_date": str(df.acq_date.max()),
        "built": date.today().isoformat(), "ring_km": gl.RING_KM,
        "regions": {k: {kk: v[kk] for kk in ("inside", "ring", "monthly")} for k, v in regions.items()},
    }
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    fields = ["lat", "lon", "date", "time_utc_hhmm", "confidence", "frp_mw", "status(i=inside,r=ring)"]
    for k, v in regions.items():
        p = OUT / f"{k}.json"
        p.write_text(json.dumps({"fields": fields, "points": v["points"]}, separators=(",", ":")), encoding="utf-8")
        print("wrote", p.name, p.stat().st_size // 1024, "KB")
    print("index", (OUT / "index.json").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
