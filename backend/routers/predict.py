from fastapi import APIRouter, Depends, HTTPException, Query
import logging
import threading

from backend import settings
from backend.middleware.rate_limit import rate_limit
from backend.services.ttl_cache import TTLCache
from backend.services.visitor_weather import visitor_weather

router = APIRouter(prefix="/api/v1", tags=["predict"])
_limit = rate_limit("predict", settings.RATE_PREDICT_PER_MIN, 60, "predictions")
_prediction_cache = TTLCache(ttl_seconds=6 * 3600)  # key: lat/lon rounded to 0.1 deg (~11 km, the weather grid size)
logger = logging.getLogger(__name__)
_place_locks = [threading.Lock() for _ in range(64)]  # the same place asked for twice at once is looked up once


@router.get("/predict", dependencies=[Depends(_limit)])
def predict(lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180),
            weather: dict | None = Depends(visitor_weather)):
    from backend.services.water_mask import is_on_water
    from wildfire_engine.inference.predictor import _is_on_land, predictor
    from wildfire_engine.weather.client import WeatherUnavailable, model_weather_time

    if not _is_on_land(lat, lon):  # the sea, a neighbouring country or an island group
        return {"outside_area": True, "message": "The model covers mainland India only."}
    if is_on_water(lat, lon):
        return {"water_body": True, "message": "Prediction disabled over water bodies."}

    key = (round(lat, 1), round(lon, 1), model_weather_time())
    cached = _prediction_cache.get(key)
    if cached is not None:
        return cached
    if weather is not None:
        return _predict(predictor, WeatherUnavailable, lat, lon, weather)
    with _place_locks[hash(key) % len(_place_locks)]:
        cached = _prediction_cache.get(key)
        if cached is None:
            cached = _predict(predictor, WeatherUnavailable, lat, lon, None)
            _prediction_cache.set(key, cached)
        return cached


def _predict(predictor, WeatherUnavailable, lat, lon, weather):
    try:
        return predictor.predict(lat, lon, weather)
    except WeatherUnavailable:
        raise HTTPException(503, "Weather data is unavailable, so no prediction can be made right now.")
    except Exception as e:
        logger.error(f"Model predict failed: {e}")
        raise HTTPException(503, "The prediction model is unavailable.")
