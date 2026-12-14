"""NASA FIRMS fire detections over India for the last 24 hours (dashboard layer, alerts, PDF report).

Built on the same download as the GIS page (services/geofence_live.py): four sensors (VIIRS NOAA-20,
NOAA-21, Suomi NPP and MODIS) over the last 5 days, cached 15 minutes. The old feed asked one sensor
for "today in UTC" only, so early in the Indian day it was almost empty.
"""
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)

WINDOW_HOURS = 24
_CONF_CODE = {"high": "h", "nominal": "n", "low": "l"}


def get_firms() -> tuple[list[dict], str]:
    """(detections from the last 24 h, time the data was fetched); ([], "") when FIRMS is unavailable."""
    from backend.services.geofence_live import _india_fires

    try:
        data = _india_fires()
    except Exception as e:  # missing key or NASA unreachable: say "not available", never invent fires
        logger.warning("FIRMS unavailable: %s", type(e).__name__)
        return [], ""
    cut = (datetime.now(timezone.utc) - timedelta(hours=WINDOW_HOURS)).isoformat().replace("+00:00", "Z")
    rows = sorted((r for r in data["rows"] if r["time_utc"] >= cut), key=lambda r: r["time_utc"], reverse=True)
    out = [{
        "lat": r["lat"], "lon": r["lon"],
        "frp": r["frp_mw"] if r["frp_mw"] is not None else 0,
        "brightness": r["brightness_k"],
        "date": r["time_utc"][:10],
        "time_utc": r["time_utc"],
        "confidence": _CONF_CODE.get(r["confidence"], "n"),
        "satellite": r["satellite"], "instrument": r["instrument"],
        "daynight": r["daynight"],
    } for r in rows]
    return out, data["fetched_at"]


def _firms_worker():
    while True:  # keeps the shared cache fresh (it refreshes itself in the background when old)
        get_firms()
        time.sleep(15 * 60)


_thread = threading.Thread(target=_firms_worker, daemon=True)


def start_firms_worker():
    if not _thread.is_alive():
        _thread.start()
