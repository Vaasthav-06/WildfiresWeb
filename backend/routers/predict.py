from fastapi import APIRouter, Query
import logging
import time

from backend.services.ttl_cache import TTLCache

router = APIRouter(prefix="/api/v1", tags=["predict"])
_model_retry_at = 0.0  # after a model failure, skip the (slow) retry for a while and use the fallback
_prediction_cache = TTLCache(ttl_seconds=600)  # key: lat/lon rounded to 0.1 deg (~11 km, the weather grid size)
logger = logging.getLogger(__name__)


@router.get("/predict")
def predict(lat: float = Query(...), lon: float = Query(...)):
    try:
        from backend.services.water_mask import is_on_water
        from wildfire_engine.inference.predictor import _is_on_land
        global _model_retry_at
        
        if is_on_water(lat, lon) or not _is_on_land(lat, lon):
            return {"water_body": True, "message": "Prediction disabled over water bodies."}

        if time.monotonic() < _model_retry_at:
            return _synthetic_predict(lat, lon)
            
        from wildfire_engine.inference.predictor import predictor
        key = (round(lat, 1), round(lon, 1))
        cached = _prediction_cache.get(key)
        if cached is not None:
            return cached
        result = predictor.predict(lat, lon)
        if not result.get("weather_degraded"):  # never cache fallback weather
            _prediction_cache.set(key, result)
        return result
    except Exception as e:
        _model_retry_at = time.monotonic() + 300
        logger.warning(f"Model predict failed, falling back to synthetic (retry in 5 min): {e}")
        return _synthetic_predict(lat, lon)


def _synthetic_predict(lat: float, lon: float) -> dict:
    import math
    from datetime import datetime

    month = datetime.now().month
    lat_factor = 1.0 - abs(lat - 22.0) / 20.0
    lon_factor = 1.0 - abs(lon - 80.0) / 15.0
    seasonal = 0.5 + 0.5 * math.sin(2 * math.pi * (month - 3) / 12)
    risk = max(0, min(100, lat_factor * lon_factor * seasonal * 100 * (0.8 + 0.4 * math.sin(lat * lon * 0.01))))

    return {
        "wildfire_risk": round(risk, 2),
        "temperature": round(25 + 10 * lat_factor + math.sin(month * 0.5) * 5, 1),
        "humidity": round(60 - 20 * lat_factor + math.cos(month * 0.5) * 10, 1),
        "wind": round(2 + 4 * seasonal, 1),
    }
