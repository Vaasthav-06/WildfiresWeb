"""GIS dashboard: real geo-fences and live NASA FIRMS fires checked against them."""

import json

from fastapi import APIRouter, HTTPException, Query, Request, Response

from backend.services import geofence_live as gl

router = APIRouter(prefix="/api/v1/geofence", tags=["geofence"])

_fences_body: bytes | None = None
_fences_etag: str | None = None


@router.get("/fences")
def get_fences(request: Request):
    """Fence polygons and watch rings (static; changes only when the boundary files change)."""
    global _fences_body, _fences_etag
    if _fences_body is None:
        _fences_body = json.dumps(gl.fences_geojson(), separators=(",", ":")).encode()
        import hashlib
        _fences_etag = '"' + hashlib.sha1(_fences_body).hexdigest()[:16] + '"'
    headers = {"ETag": _fences_etag, "Cache-Control": "public, max-age=3600"}
    if request.headers.get("if-none-match") == _fences_etag:
        return Response(status_code=304, headers=headers)
    return Response(_fences_body, media_type="application/json", headers=headers)


@router.get("/fires")
def get_fires(response: Response, days: int = Query(2, ge=1, le=gl.MAX_DAYS)):
    """Live FIRMS detections inside each fence or within the watch ring."""
    try:
        data = gl.live_fires(days)
    except gl.FirmsUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    response.headers["Cache-Control"] = "public, max-age=120"
    return data
