import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from backend.services.ttl_cache import TTLCache
from backend.services.visitor_weather import visitor_weather

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1", tags=["region-analysis"])

REGION_CENTERS = {
    "corbett": (29.39, 79.28),
    "similipal": (22.23, 86.41),
    "jyotikuchi": (26.17, 91.77),
    "laisong": (25.85, 92.95),
    "kukrail": (26.905, 80.982),
}

REGION_META = {
    "corbett": {"name": "Jim Corbett National Park", "state": "Uttarakhand"},
    "similipal": {"name": "Simlipal National Park", "state": "Odisha"},
    "jyotikuchi": {"name": "Jyotikuchi study area", "state": "Assam"},
    "laisong": {"name": "Laisong study area", "state": "Assam"},
    "kukrail": {"name": "Kukrail study area", "state": "Uttar Pradesh"},
}
_REGIONS_FILE = Path(__file__).resolve().parents[2] / "data" / "regions.json"  # built from real sources


def risk_label(risk_pct: float) -> str:
    """Band name for a 0-100 risk score, from the same RISK_TIERS as the map and legend (8 bands)."""
    from wildfire_engine.config.settings import RISK_TIERS
    score = max(0.0, min(1.0, risk_pct / 100))
    for key, (lo, hi) in RISK_TIERS.items():
        if lo <= score < hi:
            return key.replace("_", " ").title()
    return "Extreme"


def _derive_feature_importance(features: dict) -> list[dict]:
    fdi = features.get("fire_danger_index", 0)
    moisture = features.get("moisture_stress", 0)
    drying = features.get("drying_power", 0)
    heat = features.get("seasonal_heat", 0)
    temp = features.get("temp", 0)
    humidity = features.get("humidity", 0)
    wind = features.get("wind", 0)
    vpd = features.get("vpd", 0)

    items = []
    if vpd > 1.5:
        items.append({"feature": "VPD", "direction": "up", "impact": "high", "explanation": "High vapour pressure deficit dries fuels rapidly"})
    elif vpd > 0.8:
        items.append({"feature": "VPD", "direction": "up", "impact": "moderate", "explanation": "Elevated VPD increases fuel drying"})
    else:
        items.append({"feature": "VPD", "direction": "neutral", "impact": "low", "explanation": "Low VPD keeps fuels moist"})

    if temp > 32:
        items.append({"feature": "Temperature", "direction": "up", "impact": "high", "explanation": "High temperatures accelerate moisture loss"})
    elif temp > 25:
        items.append({"feature": "Temperature", "direction": "up", "impact": "moderate", "explanation": "Warm conditions support fire spread"})
    else:
        items.append({"feature": "Temperature", "direction": "neutral", "impact": "low", "explanation": "Moderate temperatures limit fire activity"})

    if humidity < 30:
        items.append({"feature": "Humidity", "direction": "down", "impact": "high", "explanation": "Very low humidity creates extreme fire conditions"})
    elif humidity < 50:
        items.append({"feature": "Humidity", "direction": "down", "impact": "moderate", "explanation": "Low humidity contributes to fuel dryness"})
    else:
        items.append({"feature": "Humidity", "direction": "neutral", "impact": "low", "explanation": "Adequate humidity suppresses fire risk"})

    if wind > 8:
        items.append({"feature": "Wind", "direction": "up", "impact": "high", "explanation": "Strong winds drive rapid fire spread"})
    elif wind > 4:
        items.append({"feature": "Wind", "direction": "up", "impact": "moderate", "explanation": "Moderate winds can increase fire intensity"})
    else:
        items.append({"feature": "Wind", "direction": "neutral", "impact": "low", "explanation": "Light winds limit fire spread"})

    if moisture > 0.7:
        items.append({"feature": "Moisture Stress", "direction": "up", "impact": "high", "explanation": "High moisture stress indicates critically dry fuels"})
    elif moisture > 0.4:
        items.append({"feature": "Moisture Stress", "direction": "up", "impact": "moderate", "explanation": "Elevated moisture stress increases fire danger"})

    if drying > 20:
        items.append({"feature": "Drying Power", "direction": "up", "impact": "high", "explanation": "Strong evaporative demand dries out vegetation"})

    items.sort(key=lambda x: {"high": 3, "moderate": 2, "low": 1}.get(x["impact"], 0), reverse=True)
    return items[:6]


def _generate_explanation(risk_pct: float, features: dict) -> str:
    return (f"Live readings: temperature {features['temp']:.0f}°C, humidity {features['humidity']:.0f}%, "
            f"wind {features['wind']:.1f} m/s, vapour pressure deficit {features['vpd']:.2f} kPa. "
            f"The model gives a fire risk of {risk_pct:.1f}% for this location.")


_region_cache = TTLCache(ttl_seconds=300)


@router.get("/region-analysis/{region}")
def region_analysis(region: str, weather: dict | None = Depends(visitor_weather)):
    if region not in REGION_CENTERS:
        raise HTTPException(status_code=404, detail=f"Unknown region: {region}")
    cached = _region_cache.get(region)
    if cached is not None:
        return cached
    result = _region_analysis_uncached(region, weather)
    if weather is None:
        _region_cache.set(region, result)
    return result


def _region_analysis_uncached(region: str, weather: dict | None = None):
    from wildfire_engine.inference.predictor import predictor
    from wildfire_engine.inference.feature_engineering import build_features
    from wildfire_engine.weather.client import WeatherUnavailable

    lat, lon = REGION_CENTERS[region]
    try:
        result = predictor.predict(lat, lon, weather)
    except WeatherUnavailable:
        raise HTTPException(503, "Live weather is unavailable, so no analysis can be made right now.")
    except Exception as e:
        logger.error(f"Prediction failed for {region}: {e}")
        raise HTTPException(503, "The prediction model is unavailable.")

    risk = result["wildfire_risk"]
    temp, humidity, wind_val = result["temperature"], result["humidity"], result["wind"]
    features = build_features(lat, lon, temp, humidity, wind_val, datetime.now().month)
    label = risk_label(risk)
    model_features = predictor._bundle["features"] if predictor.is_v2 and predictor._bundle else list(features)
    area = json.loads(_REGIONS_FILE.read_text(encoding="utf-8"))[region]["area_sq_km"]

    return {
        "region": region,
        "region_name": REGION_META[region]["name"],
        "state": REGION_META[region]["state"],
        "area_sq_km": area,
        "coordinates": {"lat": lat, "lon": lon},
        "risk": {"label": label, "probability": round(risk, 2)},
        "model": {
            "name": "XGBoost (V2)" if predictor.is_v2 else "Legacy ensemble",
            "type": type(predictor.model).__name__,
            "features": model_features,
            "feature_count": len(model_features),
        },
        "weather": {"temperature": temp, "humidity": humidity, "wind": wind_val,
                    "vpd": features["vpd"], "svp": features["svp"]},
        "feature_importance": _derive_feature_importance(features),
        "explanation": _generate_explanation(risk, features),
        "last_updated": datetime.now(timezone.utc).isoformat(),
    }
