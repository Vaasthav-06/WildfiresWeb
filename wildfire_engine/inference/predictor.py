"""Unified predictor for WILDFIRE_WEB using the shared v2 20-feature pipeline.

Primary path loads models/v2/xgboost_v2.pkl and data/v2/india_spatial_grid_v2.parquet
so WILDFIRE_WEB and wildfire_v2 serve identical probabilities from the same shared
preprocessing (src/features/shared_features.py). Legacy 14-feature wildfire_ensemble.pkl
is kept untouched as a fallback if v2 files are absent.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
import pandas as pd

from ..config import config
from .feature_engineering import build_feature_array
from ..utils.filters import apply_snowy_region_filter

_ENGINE_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = Path(__file__).resolve().parents[3]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

def _first_existing(*paths: Path) -> Path:
    return next((p for p in paths if p.exists()), paths[0])


def _add_shared_features(df: pd.DataFrame, date_col: str = "acq_date") -> pd.DataFrame:
    """Same math as src.features.shared_features (used when the parent repo's src/ is not available)."""
    try:
        from src.features.shared_features import add_shared_weather_and_time_features
        return add_shared_weather_and_time_features(df, date_col=date_col)
    except ImportError:
        out = df.copy()
        months = pd.to_datetime(out[date_col]).dt.month.to_numpy()
        out["month_sin"] = np.sin(2.0 * np.pi * months / 12.0).astype(np.float32)
        out["month_cos"] = np.cos(2.0 * np.pi * months / 12.0).astype(np.float32)
        t = out["temp"].to_numpy(dtype=np.float64)
        rh = np.clip(out["humidity"].to_numpy(dtype=np.float64), 0.0, 100.0)
        svp = 0.6108 * np.exp((17.27 * t) / (t + 237.3))
        out["vpd"] = np.maximum(svp * (1.0 - rh / 100.0), 0.0).astype(np.float32)
        out["vpd_wind"] = np.round(
            out["vpd"].to_numpy(dtype=np.float64) * out["wind"].to_numpy(dtype=np.float64), 4
        ).astype(np.float32)
        return out


_INDIA_POLY = None
_GEOJSON_PATH = _ENGINE_ROOT / "data" / "india.geojson"


def _load_india_polygon():
    global _INDIA_POLY
    if _INDIA_POLY is not None:
        return _INDIA_POLY
    if not _GEOJSON_PATH.exists():
        return None
    from shapely.geometry import shape

    with open(_GEOJSON_PATH) as f:
        gj = json.load(f)
    polys = []
    for feat in gj.get("features", []):
        try:
            polys.append(shape(feat["geometry"]))
        except Exception:
            pass
    _INDIA_POLY = polys if polys else None
    return _INDIA_POLY


def _is_on_land(lat: float, lon: float) -> bool:
    polys = _load_india_polygon()
    if polys is None:
        return True
    from shapely.geometry import Point

    pt = Point(lon, lat)
    return any(p.contains(pt) or p.touches(pt) for p in polys)


class WildfirePredictor:
    def __init__(self):
        self._bundle: Optional[dict] = None
        self._legacy_model: Optional[object] = None
        self._spatial_grid: Optional[pd.DataFrame] = None
        self.last_heatmap_weather_degraded = False
        self.last_heatmap_fallback_points = 0
        model_name = os.environ.get("WILDFIRE_V2_MODEL", "xgboost_v2.pkl")
        # Prefer the copy shipped inside WILDFIRE_WEB (works in Docker), else the parent repo's.
        self._v2_model_path = _first_existing(_ENGINE_ROOT / "models" / "v2" / model_name, _REPO_ROOT / "models" / "v2" / model_name)
        self._v2_grid_path = _first_existing(
            _ENGINE_ROOT / "data" / "v2" / "india_spatial_grid_v2.parquet",
            _REPO_ROOT / "data" / "v2" / "india_spatial_grid_v2.parquet",
        )
        self._legacy_model_path = config.models_dir / "wildfire_ensemble.pkl"

    def _ensure_loaded(self) -> None:
        if self._bundle is not None or self._legacy_model is not None:
            return
        if self._v2_model_path.exists() and self._v2_grid_path.exists():
            loaded = joblib.load(str(self._v2_model_path))
            if not isinstance(loaded, dict):  # bare estimator (e.g. xgboost_v2.pkl): wrap into the bundle format
                loaded = {"model": loaded, "features": list(loaded.get_booster().feature_names)}
            self._bundle = loaded
            self._spatial_grid = pd.read_parquet(self._v2_grid_path)
            return
        try:
            self._legacy_model = joblib.load(str(self._legacy_model_path))
        except FileNotFoundError as exc:
            raise FileNotFoundError(
                f"Neither v2 model ({self._v2_model_path}) nor legacy model ({self._legacy_model_path}) found."
            ) from exc

    @property
    def is_v2(self) -> bool:
        self._ensure_loaded()
        return self._bundle is not None

    @property
    def model(self):
        self._ensure_loaded()
        return self._bundle["model"] if self._bundle is not None else self._legacy_model

    def _predict_v2_rows(self, weather_rows: list[dict]) -> np.ndarray:
        """Score points using shared 20-feature preprocessing and v2 calibration."""
        grid = self._spatial_grid
        g_lats = grid["latitude"].to_numpy(dtype=np.float64)
        g_lons = grid["longitude"].to_numpy(dtype=np.float64)

        matched_idx = [
            int(np.argmin(np.abs(g_lats - r["lat"]) + np.abs(g_lons - r["lon"])))
            for r in weather_rows
        ]
        df = grid.iloc[matched_idx].reset_index(drop=True).copy()
        df["acq_date"] = datetime.now().strftime("%Y-%m-%d")
        df["temp"] = np.array([r["temperature"] for r in weather_rows], dtype=np.float32)
        df["humidity"] = np.array([r["humidity"] for r in weather_rows], dtype=np.float32)
        df["wind"] = np.array([r["wind"] for r in weather_rows], dtype=np.float32)
        df = _add_shared_features(df, date_col="acq_date")

        features = self._bundle["features"]
        X = df[features].astype(np.float32)
        probs = self._bundle["model"].predict_proba(X)[:, 1]
        calibrator = self._bundle.get("calibrator")
        if calibrator is not None:
            probs = calibrator.predict(probs)
        return np.asarray(probs, dtype=np.float64)

    def predict(self, lat: float, lon: float) -> dict:
        from ..weather.client import weather_client

        weather = weather_client.fetch_current(lat, lon)
        temp = weather["temperature"]
        humidity = weather["humidity"]
        wind = weather["wind"]

        if self.is_v2:
            prob = float(self._predict_v2_rows([{"lat": lat, "lon": lon, **weather}])[0])
            risk = prob * 100.0
        else:
            month = datetime.now().month
            features = build_feature_array(lat, lon, temp, humidity, wind, month)
            prob = float(self.model.predict_proba(np.array([features]))[0][1])
            risk = apply_snowy_region_filter(lat, lon, temp, prob * 100.0)

        return {
            "wildfire_risk": round(risk, 2),
            "temperature": temp,
            "humidity": humidity,
            "wind": wind,
            "model_version": f"v2-{len(self._bundle['features'])}f" if self.is_v2 else "legacy-14f",
            "weather_degraded": bool(weather.get("degraded", False)),
        }

    def predict_batch(self, points: list[tuple[float, float]]) -> list[dict]:
        from ..weather.client import weather_client

        weather_results = weather_client.fetch_batch(points)
        default_w = {"temperature": 30, "humidity": 40, "wind": 5}

        if self.is_v2:
            rows = []
            for i, (lat, lon) in enumerate(points):
                w = weather_results[i] if i < len(weather_results) else default_w
                rows.append({"lat": lat, "lon": lon, **w})
            probs = self._predict_v2_rows(rows)
            return [
                {"lat": lat, "lon": lon, "risk": round(float(p) * 100.0, 2)}
                for (lat, lon), p in zip(points, probs)
            ]

        month = datetime.now().month
        results = []
        for i, (lat, lon) in enumerate(points):
            w = weather_results[i] if i < len(weather_results) else default_w
            features = build_feature_array(lat, lon, w["temperature"], w["humidity"], w["wind"], month)
            prob = float(self.model.predict_proba(np.array([features]))[0][1])
            risk = apply_snowy_region_filter(lat, lon, w["temperature"], prob * 100.0)
            results.append({"lat": lat, "lon": lon, "risk": round(risk, 2)})
        return results

    def predict_heatmap(self, resolution: float = 0.5) -> list[dict]:
        from ..weather.client import weather_client

        bounds = config.india_bounds
        lat_min, lat_max = bounds["lat_min"], bounds["lat_max"]
        lon_min, lon_max = bounds["lon_min"], bounds["lon_max"]

        grid = []
        lat = lat_min
        while lat <= lat_max:
            lon = lon_min
            while lon <= lon_max:
                pt = (round(lat, 4), round(lon, 4))
                if _is_on_land(pt[0], pt[1]):
                    grid.append(pt)
                lon += resolution
            lat += resolution

        # Weather is fetched in small chunks with a pause between them: Open-Meteo counts every location,
        # and ~1,100 locations at once used up its per-minute limit and blocked /predict for users.
        chunk_size = int(os.environ.get("HEATMAP_WEATHER_CHUNK", "200"))
        pause_s = float(os.environ.get("HEATMAP_WEATHER_PAUSE_SECONDS", "30"))
        chunks = [grid[i : i + chunk_size] for i in range(0, len(grid), chunk_size)]
        month = datetime.now().month
        all_points = []
        default_weather = {"temperature": 30, "humidity": 40, "wind": 5, "degraded": True}

        def _fetch(c):
            try:
                return weather_client.fetch_batch(c)
            except Exception:
                return [default_weather] * len(c)

        import time as _time

        weather_lists = []
        for n, c in enumerate(chunks):
            if n and pause_s > 0 and not weather_client.is_blocked():
                _time.sleep(pause_s)
            weather_lists.append(_fetch(c))

        # Points scored with fallback weather are not real; callers read this to warn or keep older data.
        n_fallback = sum(
            1
            for chunk, wl in zip(chunks, weather_lists)
            for i in range(len(chunk))
            if i >= len(wl) or wl[i].get("degraded")
        )
        self.last_heatmap_weather_degraded = n_fallback > 0
        self.last_heatmap_fallback_points = n_fallback

        for chunk, weather_list in zip(chunks, weather_lists):

            if self.is_v2:
                rows = []
                for i, (lat, lon) in enumerate(chunk):
                    w = weather_list[i] if i < len(weather_list) else default_weather
                    rows.append({"lat": lat, "lon": lon, **w})
                probs = self._predict_v2_rows(rows)
                for (lat, lon), p in zip(chunk, probs):
                    risk = float(p) * 100.0
                    if risk > 0.5 and _is_on_land(lat, lon):
                        all_points.append({"lat": lat, "lon": lon, "risk": round(risk, 2)})
                continue

            feature_rows = []
            chunk_meta = []
            for i, (lat, lon) in enumerate(chunk):
                w = weather_list[i] if i < len(weather_list) else default_weather
                features = build_feature_array(lat, lon, w["temperature"], w["humidity"], w["wind"], month)
                feature_rows.append(features)
                chunk_meta.append((lat, lon, w["temperature"]))

            if not feature_rows:
                continue

            arr = np.array(feature_rows, dtype=np.float32)
            probs = self.model.predict_proba(arr)[:, 1]
            for i, (lat, lon, temp) in enumerate(chunk_meta):
                risk = apply_snowy_region_filter(lat, lon, temp, float(probs[i]) * 100.0)
                if risk > 0.5 and _is_on_land(lat, lon):
                    all_points.append({"lat": lat, "lon": lon, "risk": round(risk, 2)})

        return all_points


predictor = WildfirePredictor()
