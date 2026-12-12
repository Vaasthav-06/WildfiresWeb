"""How a yearly NDVI series is summarised. Used by the deforestation page and its PDF report,
so both always show the same trend for the same data."""

# First year of every series: Sentinel-2 L2A covers all of India from here on.
SERIES_FIRST_YEAR = 2019

# A change smaller than this (in NDVI units, over the whole period) is called "stable".
TREND_THRESHOLD = 0.02


def _fit_slope(xs: list[float], ys: list[float]) -> float:
    """Least-squares slope of ys against xs (0 when there is only one distinct x)."""
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return 0.0
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx


def classify(change: float) -> str:
    if change < -TREND_THRESHOLD:
        return "declining"
    if change > TREND_THRESHOLD:
        return "improving"
    return "stable"


def summarize(points: list[dict]) -> dict | None:
    """points: [{"year", "ndvi", "vegetated_pct"}], oldest first. None when there are no points.

    The trend uses a straight line fitted through every year (not just the first and last year),
    so one unusual year cannot flip the result on its own.
    """
    if not points:
        return None
    years = [p["year"] for p in points]
    ndvi = [p["ndvi"] for p in points]
    first, last = points[0], points[-1]
    slope = _fit_slope(years, ndvi) if len(points) > 1 else 0.0
    span = last["year"] - first["year"]
    fitted_change = slope * span
    veg_first, veg_last = first.get("vegetated_pct"), last.get("vegetated_pct")
    return {
        "first_year": first["year"],
        "last_year": last["year"],
        "years_measured": len(points),
        "missing_years": [y for y in range(first["year"], last["year"] + 1) if y not in set(years)],
        "first_ndvi": round(first["ndvi"], 4),
        "last_ndvi": round(last["ndvi"], 4),
        "ndvi_change": round(last["ndvi"] - first["ndvi"], 4),
        "slope_per_year": round(slope, 5),
        "fitted_change": round(fitted_change, 4),
        "vegetated_change": (round(veg_last - veg_first, 1)
                             if veg_first is not None and veg_last is not None else None),
        "trend": classify(fitted_change) if len(points) > 1 else "insufficient",
    }
