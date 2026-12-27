"""TEST ONLY: runs the real backend with every outside service replaced by a local stand-in.

No request ever leaves this computer: NASA FIRMS, Open-Meteo, Copernicus and GitHub are answered here with
made-up TEST values, and any other address is refused. The app itself never imports this file.

    venv\\Scripts\\python.exe -B backend/tests/mock_server.py --port 8000 [--root FOLDER]

--root runs another copy of the code (used to measure "before" and "after").
TEST_DATABASE_URL may point to a throwaway PostGIS database; without it the backend runs without a database.
Switch a service while it runs:  GET /__mock?firms=ok|down|slow|empty&weather=ok|down&satellite=ok|down|cloudy
"""
import argparse
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parents[2]
SNAPSHOT = "https://mock.invalid/heatmap.json"
STATE = {"firms": "ok", "weather": "ok", "satellite": "ok"}
SLOW_SECONDS = 20
CALLS: dict[str, int] = {}

# (lat, lon, hours ago, confidence, frp): inside Corbett, in its 5 km ring, elsewhere in India, outside India, old.
TEST_FIRES = [
    (29.55, 78.85, 3, "h", "12.5"), (29.56, 78.90, 5, "n", ""), (29.40, 78.80, 6, "n", "4.0"),
    (21.80, 86.40, 30, "n", "8.0"), (22.00, 79.00, 4, "n", "6.1"), (18.50, 76.20, 8, "l", "2.2"),
    (28.20, 84.00, 4, "n", "5.0"), (24.00, 90.30, 4, "n", "5.5"), (20.00, 97.00, 7, "h", "40.0"),
]


def _response(status: int, body, ctype: str = "application/json"):
    import requests
    r = requests.models.Response()
    r.status_code = status
    r._content = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode()
    r.headers["content-type"] = ctype
    r.encoding = "utf-8"
    r.reason = {200: "OK"}.get(status, "Error")
    return r


def _firms(source: str) -> str:
    modis = source.startswith("MODIS")
    bright = "brightness" if modis else "bright_ti4"
    rows = [f"latitude,longitude,{bright},scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight"]
    if STATE["firms"] != "empty" and source == "VIIRS_NOAA20_NRT":
        for lat, lon, h, conf, frp in TEST_FIRES:
            t = datetime.now(timezone.utc) - timedelta(hours=h)
            rows.append(f"{lat},{lon},330.0,0.4,0.4,{t:%Y-%m-%d},{t:%H%M},N20,VIIRS,{conf},2.0NRT,290.0,{frp},D")
    return "\n".join(rows)


def _weather(query: dict) -> object:
    n = len(str(query["latitude"]).split(","))
    one = {"hourly": {"time": [query["start_hour"]], "temperature_2m": [30.0], "relative_humidity_2m": [35.0], "wind_speed_10m": [3.0]}}
    return one if n == 1 else [one] * n


def _heatmap() -> dict:
    saved = json.loads((HERE / "data" / "cache" / "heatmap.json").read_text())
    now = time.time() - 600
    return saved | {"epoch": now, "generated_at": datetime.fromtimestamp(now, timezone.utc).isoformat()}


def _statistics(body: dict) -> dict:
    if STATE["satellite"] == "cloudy":
        return {"data": []}
    year = int(body["aggregation"]["timeRange"]["from"][:4])
    m = 0.70 - 0.01 * (year - 2019)
    stats = {"percentiles": {"10.0": m - 0.2, "50.0": m, "90.0": m + 0.1}, "mean": m, "sampleCount": 9000, "noDataCount": 900}
    return {"data": [{"outputs": {"default": {"bands": {"B0": {"stats": stats}}},
                                  "veg": {"bands": {"B0": {"stats": {"mean": 0.9}}}}}}]}


def _png() -> bytes:
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGBA", (64, 64), (26, 152, 80, 255)).save(buf, "PNG")
    return buf.getvalue()


def fake_request(self, method, url, params=None, data=None, json=None, timeout=None, **kw):
    import requests
    u = urlparse(url)
    host = u.hostname or ""
    CALLS[host] = CALLS.get(host, 0) + 1
    limit = timeout[-1] if isinstance(timeout, tuple) else (timeout or 60)
    if host == "firms.modaps.eosdis.nasa.gov":
        if STATE["firms"] == "slow":
            time.sleep(min(limit, SLOW_SECONDS))
            raise requests.ReadTimeout("mock: slow")
        if STATE["firms"] == "down":
            raise requests.ConnectionError("mock: down")
        return _response(200, _firms(u.path.split("/")[5]), "text/csv")
    if host == "api.open-meteo.com":
        if STATE["weather"] == "down":
            raise requests.ConnectionError("mock: down")
        return _response(200, _weather(params))
    if url == SNAPSHOT:
        return _response(200, _heatmap())
    if host.endswith("dataspace.copernicus.eu"):
        if "openid-connect" in u.path:
            return _response(200, {"access_token": "test", "expires_in": 3600})
        if STATE["satellite"] == "down":
            return _response(503, {"error": "mock: down"})
        if "statistics" in u.path:
            return _response(200, _statistics(json))
        if "catalog" in u.path:
            scene = {"id": "TEST_SCENE", "properties": {"datetime": json["datetime"][:10] + "T05:00:00Z", "eo:cloud_cover": 5}}
            return _response(200, {"features": [scene], "context": {}})
        return _response(200, _png(), "image/png")
    raise requests.ConnectionError(f"mock server: outside address refused ({host})")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--root", default=str(HERE))
    a = ap.parse_args()
    # Set before the app loads .env, so the real keys and the real database are never used.
    os.environ.update({
        "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", ""), "JWT_SECRET": "test-only-secret-" + "x" * 32,
        "FIRMS_API_KEY": "test", "SENTINEL_HUB_CLIENT_ID": "test", "SENTINEL_HUB_CLIENT_SECRET": "test",
        "HEATMAP_SNAPSHOT_URL": SNAPSHOT, "ENCROACHMENT_WARMUP": "0",
        "RATE_LIMIT_ENABLED": os.environ.get("RATE_LIMIT_ENABLED", "0"),
        "ALLOWED_ORIGINS": "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001",
    })
    sys.path.insert(0, a.root)
    os.chdir(a.root)
    import requests
    requests.sessions.Session.request = fake_request

    from backend.services import satellite_provider
    satellite_provider.budget._path = None  # test measurements must not count against the real allowance
    satellite_provider._CACHE_DIR = Path(tempfile.mkdtemp(prefix="wf_mock_"))  # never mix test values into the real cache
    from backend.routers import heatmap
    heatmap._CACHE_FILE = satellite_provider._CACHE_DIR / "heatmap.json"
    from backend.main import app

    @app.get("/__mock")
    def switch(firms: str | None = None, weather: str | None = None, satellite: str | None = None):
        from backend.routers import predict, region_analysis
        from backend.services import firms as firms_service, geofence_live
        from wildfire_engine.weather.client import weather_client
        STATE.update({k: v for k, v in (("firms", firms), ("weather", weather), ("satellite", satellite)) if v})
        # Forget saved answers so the new state shows at once.
        geofence_live._cache.update(at=0.0, data=None)
        if hasattr(geofence_live, "_live_memo"):
            geofence_live._retry_at, geofence_live._download = 0.0, None
            geofence_live._live_memo.clear()
        firms_service._memo.clear()
        weather_client._blocked_until = 0.0
        for cache in (predict._prediction_cache, region_analysis._region_cache):
            cache._data.clear()
        return STATE | {"calls": CALLS}

    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
