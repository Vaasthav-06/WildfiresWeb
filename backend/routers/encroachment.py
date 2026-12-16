"""Encroachment (forest change) API.

GET /api/v1/encroachment/regions                                   reserves, years, colour scales, method
GET /api/v1/encroachment/{region}/analysis?before=&after=          change statistics and patches (cached)
GET /api/v1/encroachment/{region}/export.geojson|export.csv?...    patches for GIS / spreadsheets
GET /api/v1/encroachment/{region}/point?before=&after=&lat=&lon=   measured values of one pixel
GET /api/v1/encroachment/{region}/tiles/index/{year}/{index}/{z}/{x}/{y}.png
GET /api/v1/encroachment/{region}/tiles/delta/{before}/{after}/{index}/{z}/{x}/{y}.png
GET /api/v1/encroachment/{region}/tiles/class/{before}/{after}/{kind}/{z}/{x}/{y}.png   kind: before, after, change
"""
from __future__ import annotations

import csv
import io
import json
from typing import Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request, Response

from backend.services import encroachment as enc
from backend.services import encroachment_tiles as tiles

router = APIRouter(prefix="/api/v1/encroachment", tags=["encroachment"])

Index = Literal["ndvi", "evi", "nbr", "ndmi", "bsi"]
TILE_HEADERS = {"Cache-Control": "public, max-age=604800"}


def _check(region: str, *years: int) -> None:
    have = enc._rasters().get(region)
    if not have:
        raise HTTPException(404, "Unknown region.")
    missing = [y for y in years if y not in have]
    if missing:
        raise HTTPException(404, f"No satellite composite for {region} in {', '.join(map(str, missing))}. "
                                 f"Available: {', '.join(map(str, sorted(have)))}.")


def _run_json(region: str, before: int, after: int) -> bytes:
    _check(region, before, after)
    try:
        return enc.analyse_json(region, before, after)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except enc.ImageryUnavailable as e:
        raise HTTPException(424, str(e)) from e


def _run(region: str, before: int, after: int) -> dict:
    return json.loads(_run_json(region, before, after))


@router.get("/regions")
def get_regions():
    return {"regions": enc.regions(), "legend": tiles.legend(), "method": enc.method()}


@router.get("/{region}/analysis")
def get_analysis(request: Request, region: str, before: int = Query(...), after: int = Query(...)):
    body = _run_json(region, before, after)  # validates and computes if needed
    # The browser keeps a copy but asks each time; the ETag changes whenever the data or method changes.
    etag = f'"{enc._cache_key(region, before, after)}"'
    headers = {"Cache-Control": "no-cache", "ETag": etag, "Vary": "Accept-Encoding"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(enc.analyse_gzip(region, before, after), media_type="application/json",
                        headers={**headers, "Content-Encoding": "gzip"})
    return Response(body, media_type="application/json", headers=headers)


@router.get("/{region}/export.geojson")
def export_geojson(region: str, before: int = Query(...), after: int = Query(...)):
    data = _run(region, before, after)
    body = {"type": "FeatureCollection", "name": f"{region} {before}-{after} forest change",
            "source": "Sentinel-2 L2A yearly composites; see the method on the encroachment page",
            "features": data["features"]["features"]}
    return Response(json.dumps(body), media_type="application/geo+json", headers={
        "Content-Disposition": f'attachment; filename="{region}_change_{before}_{after}.geojson"'})


@router.get("/{region}/export.csv")
def export_csv(region: str, before: int = Query(...), after: int = Query(...)):
    data = _run(region, before, after)
    cols = ["id", "label", "zone", "area_ha", "pixels", "lat", "lon", "confidence", "agreement",
            "lc_before", "lc_after", "ndvi_before", "ndvi_after", "d_ndvi", "d_nbr", "d_bsi", "inside_pct"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    for f in data["features"]["features"]:
        p = f["properties"]
        w.writerow([p.get(c) for c in cols])
    return Response(buf.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="{region}_change_{before}_{after}.csv"'})


@router.get("/{region}/point")
def get_point(region: str, before: int, after: int, lat: float = Query(..., ge=-90, le=90),
              lon: float = Query(..., ge=-180, le=180)):
    _check(region, before, after)
    return enc.point(region, before, after, lat, lon)


def _check_tile(z: int, x: int, y: int) -> None:
    if not (0 <= x < 2 ** z and 0 <= y < 2 ** z):
        raise HTTPException(404, "No such tile.")


Z = Path(..., ge=0, le=20)


def _png(data: bytes, cache: bool = True) -> Response:
    return Response(data, media_type="image/png", headers=TILE_HEADERS if cache else {"Cache-Control": "no-store"})


@router.get("/{region}/tiles/index/{year}/{index}/{z}/{x}/{y}.png")
def get_index_tile(region: str, year: int, index: Index, x: int, y: int, z: int = Z):
    _check_tile(z, x, y)
    _check(region, year)
    return _png(tiles.index_tile(region, year, index, z, x, y))


@router.get("/{region}/tiles/delta/{before}/{after}/{index}/{z}/{x}/{y}.png")
def get_delta_tile(region: str, before: int, after: int, index: Index, x: int, y: int, z: int = Z):
    _check_tile(z, x, y)
    _check(region, before, after)
    return _png(tiles.delta_tile(region, before, after, index, z, x, y))


@router.get("/{region}/tiles/class/{before}/{after}/{kind}/{z}/{x}/{y}.png")
def get_class_tile(region: str, before: int, after: int, kind: Literal["before", "after", "change"],
                   x: int, y: int, z: int = Z):
    _check_tile(z, x, y)
    _check(region, before, after)
    png = tiles.class_tile(region, before, after, kind, z, x, y)
    # Not analysed yet: blank tile that the browser must not keep.
    return _png(png, cache=True) if png is not None else _png(tiles.EMPTY, cache=False)
