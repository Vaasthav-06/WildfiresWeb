"""PDF report download endpoints."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from backend import settings
from backend.middleware.rate_limit import rate_limit
from backend.services.database import DatabaseUnavailable, is_available
from backend.services.firms import get_firms
from backend.services.report_service import generate_fire_risk_pdf, generate_deforestation_pdf
from backend.services.ttl_cache import TTLCache

router = APIRouter(prefix="/api/v1/reports", tags=["reports"])
_limit = rate_limit("reports", settings.RATE_REPORTS_PER_MIN, 60, "report downloads")
_pdf_cache = TTLCache(ttl_seconds=300, max_items=64)  # building a PDF takes CPU; the data changes slowly
Lang = Literal["en", "hi"]


def _pdf(key: tuple, build, complete=lambda: True) -> bytes:
    """Build a report or reuse a recent one. A report with missing parts is not kept."""
    pdf = _pdf_cache.get(key)
    if pdf is None:
        try:
            pdf = bytes(build())
        except DatabaseUnavailable:
            raise HTTPException(503, "The report cannot be made right now: the database cannot be reached.")
        if complete():
            _pdf_cache.set(key, pdf)
    return pdf


@router.get("/fire-risk", dependencies=[Depends(_limit)])
def download_fire_risk_report(lang: Lang = Query("en")):
    pdf = _pdf(("fire-risk", lang), lambda: generate_fire_risk_pdf(lang=lang),
               complete=lambda: is_available() and bool(get_firms()[1]))
    filename = "bharat_van_agni_vishleshan.pdf" if lang == "hi" else "india_fire_risk_analysis.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/deforestation", dependencies=[Depends(_limit)])
def download_deforestation_report(zone_id: int | None = Query(None), lang: Lang = Query("en")):
    pdf = _pdf(("deforestation", zone_id, lang), lambda: generate_deforestation_pdf(zone_id, lang=lang))
    filename = "van_katayi_riport.pdf" if lang == "hi" else "deforestation_trend_report.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
