from fastapi import APIRouter, Query
from backend.services.geo_fence import get_alerts, get_zone_summary

router = APIRouter(prefix="/api/v1", tags=["alerts"])


@router.get("/alerts")
def alerts(limit: int = Query(20, ge=1, le=100)):
    """Fires inside the reserves in the last 24 h. available=false means NASA could not be reached."""
    return get_alerts(int(limit))


@router.get("/alerts/summary")
def alerts_summary():
    return get_zone_summary()
