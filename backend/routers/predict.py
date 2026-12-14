from fastapi import APIRouter, Depends, HTTPException, Query
import logging

from backend.services.ttl_cache import TTLCache
from backend.services.visitor_weather import visitor_weather

router = APIRouter(prefix="/api/v1", tags=["predict"])
_prediction_cache = TTLCache(ttl_seconds=600)  # key: lat/lon rounded to 0.1 deg (~11 km, the weather grid size)
logger = logging.getLogger(__name__)


@router.get("/predict")
def predict(lat: float = Query(...), lon: float = Query(...), weather: dict | None = Depends(visitor_weather)):
    from backend.services.water_mask import is_on_water
    from wildfire_engine.inference.predictor import _is_on_land, predictor
    from wildfire_engine.weather.client import WeatherUnavailable

    if is_on_water(lat, lon) or not _is_on_land(lat, lon):
        return {"water_body": True, "message": "Prediction disabled over water bodies."}

    key = (round(lat, 1), round(lon, 1))
    cached = _prediction_cache.get(key)
    if cached is not None:
        return cached
    try:
        result = predictor.predict(lat, lon, weather)
    except WeatherUnavailable:
        raise HTTPException(503, "Live weather is unavailable, so no prediction can be made right now.")
    except Exception as e:
        logger.error(f"Model predict failed: {e}")
        raise HTTPException(503, "The prediction model is unavailable.")
    if weather is None:
        _prediction_cache.set(key, result)
    return result
