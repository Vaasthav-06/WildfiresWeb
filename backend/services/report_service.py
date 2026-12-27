"""PDF reports built from stored and live measurements (fixed templates, no model output)."""

import json, logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from fpdf import FPDF
from backend.services.database import query_strict

logger = logging.getLogger(__name__)
_REGIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "regions.json"

ACCENT = (37, 99, 235)       # blue-600
DARK = (15, 23, 42)           # slate-900
BODY = (51, 65, 85)           # slate-700
MUTED = (100, 116, 139)       # slate-500
LIGHT_BG = (241, 245, 249)    # slate-100
RED = (220, 38, 38)
GREEN = (22, 163, 74)
AMBER = (245, 158, 11)
WHITE = (255, 255, 255)

HI = {
    "exec_summary": "कार्यकारी सारांश",
    "monitored_zones": "निगरानी रिजर्व क्षेत्र",
    "zone_details": "रिजर्व विवरण",
    "data_sources": "डेटा स्रोत और पद्धति",
    "recommendations": "सिफारिशें",
    "zone_analysis": "क्षेत्र-दर-क्षेत्र विश्लेषण",
    "detailed_analysis": "विस्तृत विश्लेषण",
    "key_findings": "मुख्य निष्कर्ष",
    "active_fires": "सक्रिय आग (FIRMS)",
    "monitored": "निगरानी क्षेत्र",
    "avg_ndvi": "औसत NDVI",
    "zone_type": "क्षेत्र प्रकार",
    "count": "संख्या",
    "name": "नाम",
    "state": "राज्य",
    "area_ha": "क्षेत्र (हे.)",
    "ndvi_label": "NDVI",
    "cover_pct": "कवर%",
    "disturb_pct": "क्षति%",
    "trend": "रुझान",
    "declining_zones": "गिरावट क्षेत्र",
    "stable_zones": "स्थिर क्षेत्र",
    "improving_zones": "सुधार क्षेत्र",
    "declining": "गिरावट",
    "stable": "स्थिर",
    "insufficient": "वर्ष अपर्याप्त",
    "improving": "सुधार",
    "severity_high": "उच्च",
    "severity_moderate": "मध्यम",
    "severity_low": "कम",
    "field_verify": "तत्काल फील्ड सत्यापन की सिफारिश",
    "scheduled_inspect": "निर्धारित निरीक्षण की सलाह",
    "stable_msg": "क्षेत्र स्थिर प्रतीत होता है",
}

EN = {
    "exec_summary": "EXECUTIVE SUMMARY",
    "monitored_zones": "MONITORED RESERVE ZONES",
    "zone_details": "RESERVE DETAILS",
    "data_sources": "DATA SOURCES & METHODOLOGY",
    "recommendations": "RECOMMENDATIONS",
    "zone_analysis": "ZONE-BY-ZONE ANALYSIS",
    "detailed_analysis": "DETAILED ANALYSIS",
    "key_findings": "KEY FINDINGS",
    "active_fires": "Active FIRMS Fires",
    "monitored": "Monitored Zones",
    "avg_ndvi": "Avg NDVI (2025)",
    "zone_type": "Zone Type",
    "count": "Count",
    "name": "Name",
    "state": "State",
    "area_ha": "Area (ha)",
    "ndvi_label": "NDVI",
    "cover_pct": "Cover%",
    "disturb_pct": "Disturb%",
    "trend": "Trend",
    "declining_zones": "Declining Zones",
    "stable_zones": "Stable Zones",
    "improving_zones": "Improving Zones",
    "declining": "DECLINING",
    "stable": "STABLE",
    "insufficient": "TOO FEW YEARS",
    "improving": "IMPROVING",
    "severity_high": "HIGH",
    "severity_moderate": "MODERATE",
    "severity_low": "LOW",
    "field_verify": "Immediate field verification recommended",
    "scheduled_inspect": "Scheduled field inspection advised",
    "stable_msg": "Zone appears stable with minimal change",
}


def _ist(when: datetime) -> str:
    return when.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%d %B %Y, %I:%M %p IST")


def _t(lang: str, key: str) -> str:
    return (HI if lang == "hi" else EN).get(key, key)


def _build_pdf(title: str, subtitle: str, lang: str = "en", sources: str = "NASA FIRMS (VIIRS, MODIS) · OpenStreetMap") -> FPDF:
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=20)

    font_path = Path(__file__).parent / "NotoSansDevanagari.ttf"
    if font_path.exists():
        pdf.add_font("Uni", "", str(font_path))
        pdf.add_font("Uni", "B", str(font_path))
        pdf.add_font("Uni", "I", str(font_path))
    else:
        pdf.add_font("Uni", "", "Courier")
        pdf.add_font("Uni", "B", "Courier")

    if lang == "hi":
        try:
            pdf.set_text_shaping(True)  # joins Hindi letters and vowel signs correctly
        except Exception as e:  # uharfbuzz is not installed
            logger.warning("Hindi letters in the PDF are not joined correctly: %s", e)

    pdf.add_page()

    # Header bar
    pdf.set_fill_color(*ACCENT)
    pdf.rect(0, 0, 210, 8, "F")
    pdf.set_fill_color(*ACCENT)
    pdf.rect(0, 8, 210, 1.5, "F")

    # Logo / title area
    pdf.set_y(18)
    pdf.set_font("Uni", "B", 24)
    pdf.set_text_color(*DARK)
    pdf.cell(0, 10, "WILDFIRE ENGINE", ln=True, align="C")
    pdf.set_font("Uni", "", 10)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 6, "Forest Intelligence & Monitoring Platform", ln=True, align="C")

    pdf.ln(3)
    pdf.set_draw_color(*ACCENT)
    pdf.set_line_width(0.5)
    pdf.line(15, pdf.get_y(), 195, pdf.get_y())
    pdf.ln(6)

    # Title
    pdf.set_x(15)
    pdf.set_font("Uni", "B", 18)
    pdf.set_text_color(*DARK)
    pdf.multi_cell(180, 8, title, align="C")
    pdf.set_x(15)
    pdf.set_font("Uni", "I", 10)
    pdf.set_text_color(*MUTED)
    pdf.multi_cell(180, 6, subtitle, align="C")
    pdf.ln(4)

    now = _ist(datetime.now(timezone.utc))
    pdf.set_font("Uni", "", 9)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 6, f"Generated: {now}", ln=True, align="C")
    pdf.cell(0, 6, f"Data sources: {sources}", ln=True, align="C")
    pdf.ln(6)

    return pdf


def _section_header(pdf: FPDF, title: str):
    pdf.ln(4)
    pdf.set_fill_color(*ACCENT)
    pdf.set_text_color(*WHITE)
    pdf.set_font("Uni", "B", 12)
    pdf.cell(0, 8, f"  {title}", ln=True, fill=True)
    pdf.ln(3)


def _kpi_row(pdf: FPDF, items: list[tuple[str, str, str]]):
    """items: list of (label, value, color_hex)"""
    n = len(items)
    w = 180 / n
    pdf.set_font("Uni", "B", 9)
    pdf.set_text_color(*MUTED)
    for label, _, _ in items:
        pdf.cell(w, 5, label, align="C")
    pdf.ln()
    pdf.set_font("Uni", "B", 16)
    for _, value, color in items:
        r, g, b = tuple(int(color[i:i+2], 16) for i in (1, 3, 5))
        pdf.set_text_color(r, g, b)
        pdf.cell(w, 10, value, align="C")
    pdf.ln(8)
    pdf.set_text_color(*BODY)


def _body_text(pdf: FPDF, text: str, bold: bool = False, size: int = 10, indent: int = 0):
    pdf.set_x(15 + indent)
    pdf.set_font("Uni", "B" if bold else "", size)
    pdf.set_text_color(*BODY)
    pdf.multi_cell(180 - indent, 5.5, text)


def _bullet(pdf: FPDF, text: str):
    pdf.set_x(20)
    pdf.set_font("Uni", "", 10)
    pdf.set_text_color(*BODY)
    pdf.cell(5, 5, "-")
    pdf.multi_cell(170, 5.5, text.strip())


def _table(pdf: FPDF, headers: list[str], rows: list[list[str]], col_widths: list[int] = None):
    if not col_widths:
        col_widths = [180 // len(headers)] * len(headers)

    pdf.set_fill_color(*ACCENT)
    pdf.set_text_color(*WHITE)
    pdf.set_font("Uni", "B", 9)
    for h, w in zip(headers, col_widths):
        pdf.cell(w, 7, f" {h}", border=0, fill=True)
    pdf.ln()

    for i, row in enumerate(rows):
        if i % 2 == 0:
            pdf.set_fill_color(*LIGHT_BG)
        else:
            pdf.set_fill_color(*WHITE)
        pdf.set_text_color(*BODY)
        pdf.set_font("Uni", "", 9)
        for val, w in zip(row, col_widths):
            pdf.cell(w, 6, f" {val[:25]}", border=0, fill=True)
        pdf.ln()
    pdf.ln(2)


REAL_ZONES = "z.geom IS NOT NULL AND z.metadata->>'real_source' IS NOT NULL"


def _footer(pdf: FPDF, lang: str) -> None:
    pdf.set_auto_page_break(False)  # the footer fits in the bottom margin; it must not start a new page alone
    pdf.set_y(min(pdf.get_y() + 8, pdf.h - 16))
    pdf.set_draw_color(*ACCENT)
    pdf.line(15, pdf.get_y(), 195, pdf.get_y())
    pdf.ln(4)
    pdf.set_font("Uni", "I", 8)
    pdf.set_text_color(*MUTED)
    pdf.cell(0, 5, "वाइल्डफायर इंजन द्वारा उत्पन्न" if lang == "hi" else "Generated by Wildfire Engine. Verify findings in the field.", ln=True, align="C")


def _vegetation_series(zone_id: int | None = None) -> dict:
    """Measured Sentinel-2 rows per zone, oldest first: {zone name: [rows]}."""
    where = "AND z.id = %s" if zone_id else ""
    rows = query_strict(f"""
        SELECT z.name, v.year, v.ndvi, v.vegetation_cover_pct AS cover
        FROM zones z JOIN vegetation_history v ON z.id = v.zone_id
        WHERE v.notes LIKE 'Sentinel-2%%' AND {REAL_ZONES} {where}
        ORDER BY z.name, v.year
    """, (zone_id,) if zone_id else ())
    series: dict = {}
    for r in rows:
        series.setdefault(r["name"], []).append(r)
    return series


def generate_fire_risk_pdf(lang: str = "en") -> bytes:
    from backend.services.firms import get_firms
    firms_data, firms_time = get_firms()
    zones = list(json.loads(_REGIONS_FILE.read_text(encoding="utf-8")).values())  # the same five areas as the pages

    hi = lang == "hi"
    pdf = _build_pdf("भारतीय वन अग्नि जोखिम विश्लेषण" if hi else "Indian Forest Fire Report",
                     "उपग्रह डेटा रिपोर्ट" if hi else "Measured satellite and map data", lang)
    pdf.ln(4)

    _section_header(pdf, _t(lang, "exec_summary"))
    detected = str(len(firms_data)) if firms_time else "N/A"
    _kpi_row(pdf, [
        (_t(lang, "active_fires"), detected, "#DC2626"),
        (_t(lang, "monitored"), str(len(zones)), "#2563EB"),
    ])
    _body_text(pdf, (f"NASA FIRMS data fetched {_ist(datetime.fromisoformat(firms_time.replace('Z', '+00:00')))} (mainland India, last 24 hours)."
                     if firms_time else "Live FIRMS fire data is not available right now."), size=9)

    _section_header(pdf, _t(lang, "zone_details"))
    rows = [[z["name"], z["state"], f"{z['area_sq_km'] * 100:,.0f}",
             "OpenStreetMap" if z["official_boundary"] else "Study area"] for z in zones]
    _table(pdf, [_t(lang, "name"), _t(lang, "state"), _t(lang, "area_ha"), "Boundary"], rows, [65, 45, 35, 35])

    _section_header(pdf, _t(lang, "data_sources"))
    _bullet(pdf, "NASA FIRMS near real time (VIIRS NOAA-20, NOAA-21, Suomi NPP; MODIS) - fire detections.")
    _bullet(pdf, "OpenStreetMap - park outlines; study areas are approximate rectangles.")
    _footer(pdf, lang)
    return pdf.output()


def generate_deforestation_pdf(zone_id: int = None, lang: str = "en") -> bytes:
    series = _vegetation_series(zone_id)
    pdf = _build_pdf("वनस्पति प्रवृत्ति रिपोर्ट" if lang == "hi" else "Vegetation Trend Report",
                     "Sentinel-2 NDVI, same season each year", lang,
                     sources="ESA Copernicus Sentinel-2 L2A (NDVI) · OpenStreetMap (outlines)")
    pdf.ln(2)
    if not series:
        _body_text(pdf, "No measured vegetation data is available for this selection.", size=10)
        _footer(pdf, lang)
        return pdf.output()

    from backend.services.vegetation_trend import summarize
    trend = {n: summarize([{"year": r["year"], "ndvi": float(r["ndvi"])} for r in rows])["trend"]
             for n, rows in series.items()}
    _section_header(pdf, _t(lang, "exec_summary"))
    _kpi_row(pdf, [
        (_t(lang, "declining_zones"), str(list(trend.values()).count("declining")), "#DC2626"),
        (_t(lang, "stable_zones"), str(list(trend.values()).count("stable")), "#F59E0B"),
        (_t(lang, "improving_zones"), str(list(trend.values()).count("improving")), "#16A34A"),
    ])

    _section_header(pdf, _t(lang, "zone_analysis"))
    _table(pdf, [_t(lang, "name"), "Years", "NDVI first", "NDVI last", _t(lang, "trend")],
           [[n[:28], f"{r[0]['year']}-{r[-1]['year']}", f"{r[0]['ndvi']:.3f}", f"{r[-1]['ndvi']:.3f}", _t(lang, trend[n])]
            for n, r in series.items()], [62, 30, 28, 28, 32])

    _section_header(pdf, _t(lang, "detailed_analysis"))
    for name, rows in series.items():
        _body_text(pdf, name, bold=True, size=10)
        _body_text(pdf, "; ".join(f"{r['year']}: NDVI {r['ndvi']:.3f}, vegetated {r['cover']:.0f}%" for r in rows), size=9)
        pdf.ln(2)
    _body_text(pdf, "A straight line is fitted through every year's NDVI. The trend is 'declining' or 'improving' when "
                    "that line changes by more than 0.02 NDVI over the period; otherwise 'stable'.", size=8)
    _footer(pdf, lang)
    return pdf.output()
