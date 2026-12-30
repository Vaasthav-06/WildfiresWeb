"""Satellite monitoring and change detection API."""

import csv
import io
import threading
import uuid
import time
import logging
import json
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from backend import settings
from backend.middleware.auth_middleware import require_admin
from backend.middleware.rate_limit import rate_limit
from backend.services.database import query, query_strict, execute, DatabaseUnavailable
from backend.services.satellite_provider import (
    get_provider, SatelliteScanResult, DATA_SOURCE_PREFIX, DATA_SOURCE, season_dates, validate_period,
    EARLIEST_DATE, MAX_PERIOD_DAYS, CLOUD_FILTER_PCT, SatelliteBudgetExceeded, SatelliteBusy,
    SatelliteServiceError, ZoneNotFound, budget, scan_slot,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/monitoring", tags=["monitoring"])

_scheduler_running = False
_scheduler_interval = 86400  # 24 hours

_sat_limit = rate_limit("satellite", settings.RATE_SATELLITE_PER_HOUR, 3600, "satellite measurements")
_img_limit = rate_limit("satellite-image", settings.RATE_SAT_IMAGE_PER_HOUR, 3600, "satellite pictures")
_scan_day = rate_limit("scan-day", settings.RATE_SCAN_PER_DAY, 86400, "comparisons today")
_img_day = rate_limit("image-day", settings.RATE_SAT_IMAGE_PER_DAY, 86400, "satellite pictures today")


def _strict(sql: str, params: tuple = None) -> list[dict]:
    try:
        return query_strict(sql, params)
    except DatabaseUnavailable:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")


class ScanRequest(BaseModel):
    """Either two years (the default season of each is compared) or four exact dates."""
    zone_id: int
    before_year: int = Field(2019, ge=1, le=9998)  # what a date can hold; validate_period explains the real limits
    after_year: int = Field(2025, ge=1, le=9998)
    before_start: date | None = None
    before_end: date | None = None
    after_start: date | None = None
    after_end: date | None = None


def _periods(req: ScanRequest) -> tuple[tuple[date, date], tuple[date, date], str | None]:
    dates = (req.before_start, req.before_end, req.after_start, req.after_end)
    if all(d is None for d in dates):
        before, after, source = season_dates(req.before_year), season_dates(req.after_year), DATA_SOURCE
    elif any(d is None for d in dates):
        raise ValueError("Give all four dates: baseline start and end, comparison start and end.")
    else:
        before, after, source = (req.before_start, req.before_end), (req.after_start, req.after_end), None
    validate_period(*before, "Baseline period")
    validate_period(*after, "Comparison period")
    if before == after:
        raise ValueError("The baseline and comparison periods are the same. Pick two different periods.")
    return before, after, source


@router.get("/limits")
def get_limits():
    """Date rules the page checks before sending a scan."""
    return {"earliest_date": EARLIEST_DATE.isoformat(), "max_period_days": MAX_PERIOD_DAYS,
            "cloud_filter_pct": CLOUD_FILTER_PCT, "default_season": [d.isoformat() for d in season_dates(2000)]}


@router.get("/history")
def get_scan_history(limit: int = Query(20, ge=1, le=100)):
    try:
        rows = query_strict(
            """SELECT s.id, s.zone_id, z.name as zone_name, z.type as zone_type,
                      s.before_year, s.after_year, s.severity, s.change_type, s.confidence,
                      s.affected_area_ha, s.data_source, s.summary, s.created_at, s.ndvi_change,
                      s.before_ndvi, s.after_ndvi
               FROM monitoring_scans s JOIN zones z ON s.zone_id = z.id
               WHERE s.data_source LIKE %s
               ORDER BY s.created_at DESC LIMIT %s""",
            (DATA_SOURCE_PREFIX + "%", limit),
        )
    except DatabaseUnavailable:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")
    return [
        {
            "id": r["id"], "zone_id": r["zone_id"], "zone_name": r["zone_name"],
            "zone_type": r["zone_type"], "before_year": r["before_year"],
            "after_year": r["after_year"], "severity": r["severity"],
            "change_type": r["change_type"], "confidence": r["confidence"],
            "affected_area_ha": r["affected_area_ha"], "data_source": r["data_source"],
            "summary": r["summary"], "created_at": r["created_at"].isoformat(),
            "ndvi_change": r["ndvi_change"], "before_ndvi": r["before_ndvi"], "after_ndvi": r["after_ndvi"],
        }
        for r in rows
    ]


@router.post("/scan", dependencies=[Depends(_sat_limit), Depends(_scan_day)])
def run_scan(req: ScanRequest):
    try:
        before, after, source = _periods(req)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))
    provider = get_provider()
    if not provider.is_available():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Cannot log in to the Copernicus satellite service. Check the Sentinel Hub keys.")
    try:
        with scan_slot():
            result = provider.analyze_periods(req.zone_id, before, after, data_source=source)
    except SatelliteBusy:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "The server is busy with other satellite measurements. Try again in a minute.")
    except (SatelliteBudgetExceeded, SatelliteServiceError) as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    except DatabaseUnavailable:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Database unavailable")
    except ZoneNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Zone not found")
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                            detail="No clear Sentinel-2 images were found for one of the periods (too cloudy or no "
                                   "images). Try a longer period or a drier season, for example October to December.")

    _store_scan(result)
    return result.to_dict()


@router.get("/ndvi-image", dependencies=[Depends(_img_limit), Depends(_img_day)])
def ndvi_image(zone_id: int, start: date, end: date):
    """PNG of the measured per-pixel median NDVI of a zone in one period."""
    try:
        validate_period(start, end, "Period")
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))
    rows = _strict("SELECT ST_AsGeoJSON(geom) AS geojson FROM zones WHERE id = %s AND geom IS NOT NULL", (zone_id,))
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Zone not found")
    try:
        png = get_provider().ndvi_image(json.loads(rows[0]["geojson"]), start, end)
    except SatelliteBusy:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The server is busy with other satellite measurements. Try again in a minute.")
    except (SatelliteBudgetExceeded, SatelliteServiceError) as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    if png is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No satellite picture for this period")
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


_scan_jobs: dict[str, dict] = {}
_scan_jobs_lock = threading.Lock()
_MAX_SCAN_JOBS = 50


def _run_scan_all(job_id: str, before_year: int, after_year: int) -> None:
    try:
        zones = query("SELECT id, name FROM zones WHERE type = 'reserve' AND geom IS NOT NULL")
        provider = get_provider()
        results = []
        for i, z in enumerate(zones, 1):
            result = provider.analyze_zone(z["id"], before_year, after_year)
            if result:
                _store_scan(result)
                results.append(result.to_dict())
            with _scan_jobs_lock:
                _scan_jobs[job_id]["progress"] = {"done": i, "total": len(zones)}
        outcome = {"status": "done", "result": {"scanned": len(zones), "results": results, "provider": provider.get_source_name()}}
    except (SatelliteBudgetExceeded, SatelliteServiceError) as e:
        outcome = {"status": "failed", "error": str(e)}
    except Exception as e:
        logger.error(f"scan-all job {job_id} failed: {e}")
        outcome = {"status": "failed", "error": "The scan stopped because of a server error."}
    with _scan_jobs_lock:
        _scan_jobs[job_id].update(outcome)


@router.post("/scan-all", status_code=status.HTTP_202_ACCEPTED)
def scan_all_zones(before_year: int = Query(2019, ge=2015, le=2100), after_year: int = Query(2025, ge=2015, le=2100),
                   _: dict = Depends(require_admin)):
    """Start a scan of all reserves in the background (admins only); poll GET /scan-all/{job_id}."""
    job_id = uuid.uuid4().hex
    with _scan_jobs_lock:
        if any(j["status"] == "running" for j in _scan_jobs.values()):
            raise HTTPException(status.HTTP_409_CONFLICT, "A scan of all reserves is already running.")
        if len(_scan_jobs) >= _MAX_SCAN_JOBS:
            _scan_jobs.pop(next(iter(_scan_jobs)))
        _scan_jobs[job_id] = {"job_id": job_id, "status": "running", "progress": {"done": 0, "total": None}}
    threading.Thread(target=_run_scan_all, args=(job_id, before_year, after_year), daemon=True).start()
    return {"job_id": job_id, "status": "running", "status_url": f"/api/v1/monitoring/scan-all/{job_id}"}


@router.get("/scan-all/{job_id}")
def scan_all_status(job_id: str):
    with _scan_jobs_lock:
        job = _scan_jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown scan job")
        return dict(job)


@router.get("/scheduler")
def scheduler_status():
    return {"running": _scheduler_running, "interval_hours": _scheduler_interval / 3600}


def start_monitoring_scheduler():
    global _scheduler_running
    if _scheduler_running:
        return
    _scheduler_running = True

    def _worker():
        while _scheduler_running:
            try:
                logger.info("Scheduled monitoring scan starting...")
                zones = query("SELECT id FROM zones WHERE type = 'reserve' AND geom IS NOT NULL")
                provider = get_provider()
                for z in zones:
                    result = provider.analyze_zone(z["id"], 2019, 2025)
                    if result:
                        _store_scan(result)
                logger.info(f"Scheduled scan completed for {len(zones)} zones")
            except Exception as e:
                logger.error(f"Scheduled scan failed: {e}")
            time.sleep(_scheduler_interval)

    threading.Thread(target=_worker, daemon=True).start()
    logger.info("Monitoring scheduler started")


@router.get("/export/csv")
def export_csv(zone_id: int | None = None):
    if zone_id:
        rows = _strict(
            "SELECT * FROM monitoring_scans WHERE zone_id = %s AND data_source LIKE %s ORDER BY created_at DESC",
            (zone_id, DATA_SOURCE_PREFIX + "%"),
        )
    else:
        rows = _strict("SELECT * FROM monitoring_scans WHERE data_source LIKE %s ORDER BY created_at DESC LIMIT 100",
                       (DATA_SOURCE_PREFIX + "%",))

    cols = ["id", "zone_id", "before_year", "after_year", "before_ndvi", "after_ndvi", "ndvi_change",
            "severity", "confidence", "affected_area_ha", "data_source", "created_at"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    for r in rows:
        w.writerow([r["created_at"].isoformat() if c == "created_at" else r[c] for c in cols])
    return Response(content=buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=monitoring_report.csv"})


@router.get("/provider")
def get_provider_info():
    p = get_provider()  # shared provider: the login token is reused, so this is quick after the first call
    return {"name": p.get_source_name(), "available": p.is_available(), "budget": budget.status()}


@router.get("/zone/{zone_id}")
def get_zone_scans(zone_id: int):
    rows = _strict(
        "SELECT * FROM monitoring_scans WHERE zone_id = %s AND data_source LIKE %s ORDER BY created_at DESC LIMIT 10",
        (zone_id, DATA_SOURCE_PREFIX + "%"),
    )
    return [
        {
            "id": r["id"], "before_year": r["before_year"], "after_year": r["after_year"],
            "severity": r["severity"], "confidence": r["confidence"],
            "ndvi_change": r["ndvi_change"], "affected_area_ha": r["affected_area_ha"],
            "data_source": r["data_source"], "summary": r["summary"], "created_at": r["created_at"].isoformat(),
        }
        for r in rows
    ]


@router.get("/encroachment/{zone_id}")
def detect_encroachment(zone_id: int, before_year: int = Query(2019, ge=2015, le=2100), after_year: int = Query(2025, ge=2015, le=2100),
                        _: dict = Depends(require_admin)):
    # Not used by any page; admin-only so it cannot spend the satellite quota. Its risk_level values are
    # fixed numbers per NDVI-change band, not a measured score.
    zone = _strict("SELECT name, type, area_ha FROM zones WHERE id = %s", (zone_id,))
    if not zone:
        raise HTTPException(status_code=404, detail="Zone not found")

    provider = get_provider()
    try:
        result = provider.analyze_zone(zone_id, before_year, after_year)
    except (SatelliteBudgetExceeded, SatelliteServiceError) as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    if not result:
        raise HTTPException(status_code=404, detail="No data for this zone")

    is_protected = zone[0]["type"] in ("reserve", "core_forest", "eco_sensitive")
    change = result.ndvi_change

    encroachment_risk = "none"
    risk_level = 0
    if is_protected and change < -0.02:
        if change < -0.10:
            encroachment_risk = "high"
            risk_level = 85
        elif change < -0.05:
            encroachment_risk = "medium"
            risk_level = 60
        else:
            encroachment_risk = "low"
            risk_level = 30

    return {
        "zone_id": zone_id,
        "zone_name": zone[0]["name"],
        "zone_type": zone[0]["type"],
        "is_protected": is_protected,
        "before_year": before_year,
        "after_year": after_year,
        "ndvi_change": change,
        "encroachment_risk": encroachment_risk,
        "risk_level": risk_level,
        "affected_area_ha": result.affected_area_ha,
        "change_type": result.change_type,
        "data_source": result.data_source,
        "evidence": {
            "ndvi_decline": abs(change) > 0.02,
            "sustained_change": abs(change) > 0.05,
            "protected_zone": is_protected,
        },
        "summary": result.summary,
        "recommendation": (
            "Immediate field verification required. Large vegetation loss measured within protected area boundaries."
            if encroachment_risk == "high"
            else "Field inspection recommended. Moderate vegetation change detected. Verify against permitted activities."
            if encroachment_risk == "medium"
            else "Monitor for further change. Minor vegetation variation within normal range."
            if encroachment_risk == "low"
            else "No encroachment indicators detected. Vegetation within expected parameters."
        ),
    }


def _store_scan(result: SatelliteScanResult):
    execute(
        """INSERT INTO monitoring_scans (zone_id, before_year, after_year, before_ndvi, after_ndvi,
           ndvi_change, severity, confidence, change_type, affected_area_ha, data_source, summary)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (result.zone_id, result.before_year, result.after_year, result.before_ndvi,
         result.after_ndvi, result.ndvi_change, result.severity, result.confidence,
         result.change_type, result.affected_area_ha, result.data_source, result.summary),
    )
