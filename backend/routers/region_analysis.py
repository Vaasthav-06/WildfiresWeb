import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from backend.services.ttl_cache import TTLCache
from backend.services.visitor_weather import visitor_weather

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1", tags=["region-analysis"])

_REGIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "regions.json"  # built from real sources
REGIONS: dict[str, dict] = json.loads(_REGIONS_FILE.read_text(encoding="utf-8"))
# The point scored for each reserve. It lies inside the reserve's outline (checked by a test); the frontend
# reads the same points from its copy of this file.
SCORE_POINTS = {rid: tuple(r["score_point"]) for rid, r in REGIONS.items()}


def risk_label(risk_pct: float) -> str:
    """Band name for a 0-100 risk score, from the same RISK_TIERS as the map and legend (8 bands)."""
    from wildfire_engine.config.settings import RISK_TIERS
    score = max(0.0, min(1.0, risk_pct / 100))
    for key, (lo, hi) in RISK_TIERS.items():
        if lo <= score < hi:
            return key.replace("_", " ").title()
    return "Extreme"


def _weather_notes(temp: float, humidity: float, wind: float, vpd: float) -> list[dict]:
    """What this weather means for fire in general, from fixed rules. This is NOT the model's reasoning."""
    def note(name, direction, impact, text):
        return {"feature": name, "direction": direction, "impact": impact, "explanation": text}

    notes = [
        note("VPD", "up", "high", "Very dry air, plants and litter dry quickly") if vpd > 1.5 else
        note("VPD", "up", "moderate", "Dry air, plants and litter are drying") if vpd > 0.8 else
        note("VPD", "neutral", "low", "Moist air, plants and litter dry slowly"),
        note("Temperature", "up", "high", "Hot, moisture is lost quickly") if temp > 32 else
        note("Temperature", "up", "moderate", "Warm, moisture is lost faster") if temp > 25 else
        note("Temperature", "neutral", "low", "Mild or cool"),
        note("Humidity", "down", "high", "Very low humidity") if humidity < 30 else
        note("Humidity", "down", "moderate", "Low humidity") if humidity < 50 else
        note("Humidity", "neutral", "low", "Humid air"),
        note("Wind", "up", "high", "Strong wind can spread a fire quickly") if wind > 8 else
        note("Wind", "up", "moderate", "Moderate wind can help a fire spread") if wind > 4 else
        note("Wind", "neutral", "low", "Light wind"),
    ]
    order = {"high": 3, "moderate": 2, "low": 1}
    return sorted(notes, key=lambda n: order[n["impact"]], reverse=True)


def _ist_date(iso: str) -> str:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).strftime("%d %B").lstrip("0")  # 12:00 UTC is the same date in India


def _generate_explanation(risk_pct: float, features: dict) -> str:
    return (f"Weather of {_ist_date(features['hour'])}, 5:30 PM in India: temperature {features['temp']:.0f}°C, humidity {features['humidity']:.0f}%, "
            f"wind {features['wind']:.1f} m/s, vapour pressure deficit {features['vpd']:.2f} kPa. "
            f"The model gives a fire risk score of {risk_pct:.1f}% for this point.")


_region_cache = TTLCache(ttl_seconds=300)


@router.get("/region-analysis/{region}")
def region_analysis(region: str, weather: dict | None = Depends(visitor_weather)):
    from wildfire_engine.weather.client import model_weather_time
    if region not in SCORE_POINTS:
        raise HTTPException(status_code=404, detail=f"Unknown region: {region}")
    key = (region, model_weather_time())
    cached = _region_cache.get(key)
    if cached is not None:
        return cached
    result = _region_analysis_uncached(region, weather)
    if weather is None:
        _region_cache.set(key, result)
    return result


def _region_analysis_uncached(region: str, weather: dict | None = None):
    from wildfire_engine.inference.predictor import predictor
    from wildfire_engine.inference.feature_engineering import build_features
    from wildfire_engine.weather.client import WeatherUnavailable

    lat, lon = SCORE_POINTS[region]
    info = REGIONS[region]
    try:
        result = predictor.predict(lat, lon, weather)
    except WeatherUnavailable:
        raise HTTPException(503, "Weather data is unavailable, so no analysis can be made right now.")
    except Exception as e:
        logger.error(f"Prediction failed for {region}: {e}")
        raise HTTPException(503, "The prediction model is unavailable.")

    risk = result["wildfire_risk"]
    temp, humidity, wind_val = result["temperature"], result["humidity"], result["wind"]
    features = build_features(lat, lon, temp, humidity, wind_val, datetime.now().month)
    label = risk_label(risk)
    model_features = predictor._bundle["features"] if predictor.is_v2 and predictor._bundle else list(features)

    return {
        "region": region,
        "region_name": info["name"],
        "state": info["state"],
        "area_sq_km": info["area_sq_km"],
        "official_boundary": info["official_boundary"],
        "coordinates": {"lat": lat, "lon": lon},
        "risk": {"label": label, "probability": round(risk, 2)},
        "model": {
            "name": "XGBoost (V2)" if predictor.is_v2 else "Legacy ensemble",
            "type": type(predictor.model).__name__,
            "features": model_features,
            "feature_count": len(model_features),
        },
        "weather": {"temperature": temp, "humidity": humidity, "wind": wind_val,
                    "vpd": features["vpd"], "svp": features["svp"], "time": result["weather_time"]},
        "feature_importance": _weather_notes(temp, humidity, wind_val, features["vpd"]),
        "explanation": _generate_explanation(risk, features | {"hour": result["weather_time"]}),
        "last_updated": datetime.now(timezone.utc).isoformat(),
    }
