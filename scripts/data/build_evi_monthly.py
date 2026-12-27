"""Build data/v2/evi_monthly_mean.npz: the usual vegetation greenness (EVI) of every month for each 0.25° cell.

The risk model was trained with the EVI of the month before. NASA MODIS (MOD13A3) data in the research repo
ends in December 2025, so the site uses each calendar month's average over 2018-2025. Every value comes from
the research repo's cube of those satellite images (../data/v2/evi_monthly_cube.npz, read only).

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe scripts/data/build_evi_monthly.py
"""
import warnings
from pathlib import Path

import numpy as np

WEB = Path(__file__).resolve().parents[2]
CUBE = WEB.parent / "data" / "v2" / "evi_monthly_cube.npz"
OUT = WEB / "data" / "v2" / "evi_monthly_mean.npz"
LAT0, LON0, STEP = 8.0, 68.25, 0.25  # centre of the cube's first cell, and the cell size


def main() -> None:
    src = np.load(CUBE)
    cube, months = src["evi_cube"], [str(m) for m in src["months"]]
    if months[0] != "2018-01" or len(months) % 12:
        raise SystemExit("The cube must hold whole years, starting in January 2018.")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # cells with no value in any year stay empty
        mean = np.stack([np.nanmean(cube[k::12], axis=0) for k in range(12)]).astype(np.float32)
    np.savez_compressed(OUT, evi=mean, lat0=LAT0, lon0=LON0, step=STEP, years=f"{months[0][:4]}-{months[-1][:4]}")
    print(f"Wrote {OUT} ({OUT.stat().st_size // 1024} KB), {months[0]} to {months[-1]}")


if __name__ == "__main__":
    main()
