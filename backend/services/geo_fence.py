"""Fire alerts for the dashboard and the Reserve Risk Analysis page.

An alert is a NASA FIRMS detection of the last 24 hours inside a monitored reserve. It is worked out from the
same download and the same fences as the Reserve Fire Alerts page (services/geofence_live.py), so the pages
always agree, an alert ends 24 hours after the satellite saw the fire, and nothing is shown as "clear" when
NASA cannot be reached.
"""
from backend.services import geofence_live as gl

ALERT_HOURS = 24
_CONF_CODE = {"high": "h", "nominal": "n", "low": "l"}


def _inside() -> tuple[list[dict], str]:
    """(detections inside a fence, newest first; time of the download). Raises gl.FirmsUnavailable."""
    data = gl.live_fires(ALERT_HOURS // 24)
    return [d for d in data["detections"] if d["status"] == "inside"], data["fetched_at"]


def get_alerts(limit: int = 20) -> dict:
    try:
        found, updated = _inside()
    except gl.FirmsUnavailable:
        return {"alerts": [], "count": 0, "total": 0, "available": False, "updated": ""}
    regions = {r["id"]: r for r in gl.fences()["regions"]}
    alerts = [{
        "key": f"{d['region_id']}_{d['lat']}_{d['lon']}_{d['time_utc']}_{d['satellite']}",
        "zone_id": d["region_id"], "zone_name": regions[d["region_id"]]["name"],
        "state": regions[d["region_id"]]["state"],
        "lat": d["lat"], "lon": d["lon"], "brightness": d["brightness_k"],
        "frp": d["frp_mw"] if d["frp_mw"] is not None else 0,  # kept numeric for older clients
        "frp_reported": d["frp_mw"] is not None,
        "confidence": _CONF_CODE.get(d["confidence"], "n"),
        "date": d["time_utc"][:10],
        "detected_at": d["time_utc"],  # when the satellite saw it, not when the server noticed
        "status": "active",
    } for d in found]
    return {"alerts": alerts[:limit], "count": min(limit, len(alerts)), "total": len(alerts),
            "available": True, "updated": updated}


def get_zone_summary() -> dict:
    """Alerts per reserve. status: safe (none), watch (1-2), active (3 or more) or unknown (no NASA data)."""
    try:
        found, updated = _inside()
    except gl.FirmsUnavailable:
        found, updated = [], ""
    zones = []
    for r in gl.fences()["regions"]:
        mine = [d for d in found if d["region_id"] == r["id"]]
        status = "unknown" if not updated else "active" if len(mine) >= 3 else "watch" if mine else "safe"
        zones.append({
            "zone_id": r["id"], "zone_name": r["name"], "state": r["state"], "alert_count": len(mine),
            "max_frp": max((d["frp_mw"] or 0 for d in mine), default=0),
            "high_confidence": sum(d["confidence"] == "high" for d in mine), "status": status,
        })
    return {"zones": zones, "available": bool(updated), "updated": updated}
