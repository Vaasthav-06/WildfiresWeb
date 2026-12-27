"""Unified predictor for WILDFIRE_WEB using the shared v2 20-feature pipeline.

Primary path loads models/v2/xgboost_v2.pkl and data/v2/india_spatial_grid_v2.parquet
so WILDFIRE_WEB and wildfire_v2 serve identical probabilities from the same shared
preprocessing (src/features/shared_features.py). Legacy 14-feature wildfire_ensemble.pkl
is kept untouched as a fallback if v2 files are absent.
"""
from __future__ import annotations

import json
import logging
import os
import sys
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
import pandas as pd

from ..config import config
from .feature_engineering import build_feature_array
from ..utils.filters import apply_snowy_region_filter

logger = logging.getLogger(__name__)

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
# Natural Earth 1:10m mainland India, the research paper's verified study-domain outline.
_GEOJSON_PATH = _ENGINE_ROOT / "data" / "india_ne10m_mainland.geojson"


def _load_india_polygon():
    global _INDIA_POLY
    if _INDIA_POLY is not None:
        return _INDIA_POLY
    if not _GEOJSON_PATH.exists():
        return None
    from shapely.geometry import shape
    from shapely.prepared import prep

    with open(_GEOJSON_PATH, encoding="utf-8") as f:
        gj = json.load(f)
    polys = []
    for feat in gj.get("features", []):
        try:
            polys.append(prep(shape(feat["geometry"])))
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
    return any(p.intersects(pt) for p in polys)  # inside or on the outline


class WildfirePredictor:
    def __init__(self):
        self._load_lock = threading.Lock()
        self._bundle: Optional[dict] = None
        self._legacy_model: Optional[object] = None
        self._spatial_grid: Optional[pd.DataFrame] = None
        self._evi: Optional[dict] = None  # monthly EVI, see _evi_for
        self.last_heatmap_missing_points = 0
        self.last_heatmap_weather_time: Optional[datetime] = None
        model_name = os.environ.get("WILDFIRE_V2_MODEL", "xgboost_v2.pkl")
        # Prefer the copy shipped inside WILDFIRE_WEB (works in Docker), else the parent repo's.
        self._v2_model_path = _first_existing(_ENGINE_ROOT / "models" / "v2" / model_name, _REPO_ROOT / "models" / "v2" / model_name)
        self._v2_grid_path = _first_existing(
            _ENGINE_ROOT / "data" / "v2" / "india_spatial_grid_v2.parquet",
            _REPO_ROOT / "data" / "v2" / "india_spatial_grid_v2.parquet",
        )
        self._evi_path = _ENGINE_ROOT / "data" / "v2" / "evi_monthly_mean.npz"
        self._legacy_model_path = config.models_dir / "wildfire_ensemble.pkl"

    def _ensure_loaded(self) -> None:
        if self._bundle is not None or self._legacy_model is not None:
            return
        with self._load_lock:  # the start-up warm-up and the first visitor may arrive together
            if self._bundle is None and self._legacy_model is None:
                self._load()

    def _load(self) -> None:
        if self._v2_model_path.exists() and self._v2_grid_path.exists():
            loaded = joblib.load(str(self._v2_model_path))
            if not isinstance(loaded, dict):  # bare estimator (e.g. xgboost_v2.pkl): wrap into the bundle format
                loaded = {"model": loaded, "features": list(loaded.get_booster().feature_names)}
            self._spatial_grid = pd.read_parquet(self._v2_grid_path)
            try:
                with np.load(self._evi_path) as f:
                    self._evi = {k: f[k] for k in ("evi", "lat0", "lon0", "step")}
            except OSError:
                logger.error("%s is missing: the risk map uses the December 2025 EVI in every month", self._evi_path.name)
            self._bundle = loaded  # last: from here on other threads use the grid and the EVI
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

    def _evi_for(self, cells: pd.DataFrame, day: datetime) -> np.ndarray:
        """EVI of the month before `day` (as in training): that calendar month's 2018-2025 average.
        A cell with no value for that month keeps the grid's own EVI (December 2025)."""
        own = cells["evi"].to_numpy(dtype=np.float32)
        if self._evi is None:
            return own
        e = self._evi
        i = np.rint((cells["latitude"].to_numpy(dtype=np.float64) - e["lat0"]) / e["step"]).astype(int)
        j = np.rint((cells["longitude"].to_numpy(dtype=np.float64) - e["lon0"]) / e["step"]).astype(int)
        values = e["evi"][(day.month - 2) % 12, np.clip(i, 0, e["evi"].shape[1] - 1), np.clip(j, 0, e["evi"].shape[2] - 1)]
        return np.where(np.isfinite(values), values, own)

    def _predict_v2_rows(self, weather_rows: list[dict], day: datetime | None = None) -> np.ndarray:
        """Score points for the UTC day `day` (default today). The weather must be that of 12:00 UTC the day before."""
        day = day or datetime.now(timezone.utc)
        grid = self._spatial_grid
        g_lats = grid["latitude"].to_numpy(dtype=np.float64)
        g_lons = grid["longitude"].to_numpy(dtype=np.float64)

        matched_idx = [
            int(np.argmin(np.abs(g_lats - r["lat"]) + np.abs(g_lons - r["lon"])))
            for r in weather_rows
        ]
        df = grid.iloc[matched_idx].reset_index(drop=True).copy()
        df["evi"] = self._evi_for(df, day)
        df["acq_date"] = day.strftime("%Y-%m-%d")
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

    def predict(self, lat: float, lon: float, weather: dict | None = None) -> dict:
        """`weather` = readings of model_weather_time() the caller already has; otherwise they are fetched here."""
        from ..weather.client import model_weather_time, weather_client

        hour = model_weather_time()
        day = hour + timedelta(hours=12)
        if weather is None:
            weather = weather_client.fetch_point(lat, lon, hour)
        else:
            self._ensure_loaded()
        temp = weather["temperature"]
        humidity = weather["humidity"]
        wind = weather["wind"]

        if self.is_v2:
            prob = float(self._predict_v2_rows([{"lat": lat, "lon": lon, **weather}], day)[0])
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
            "weather_time": f"{hour:%Y-%m-%dT%H:%MZ}",
            "model_version": f"v2-{len(self._bundle['features'])}f" if self.is_v2 else "legacy-14f",
        }

    def _score_points(self, points: list[tuple[float, float]], weather: list[dict | None], day: datetime | None = None) -> list[dict]:
        """Risk for the points that have weather; points without it are left out."""
        live = [(p, w) for p, w in zip(points, weather) if w is not None]
        if not live:
            return []
        if self.is_v2:
            probs = self._predict_v2_rows([{"lat": lat, "lon": lon, **w} for (lat, lon), w in live], day)
            risks = [float(p) * 100.0 for p in probs]
        else:
            month = datetime.now().month
            rows = [build_feature_array(lat, lon, w["temperature"], w["humidity"], w["wind"], month)
                    for (lat, lon), w in live]
            probs = self.model.predict_proba(np.array(rows, dtype=np.float32))[:, 1]
            risks = [apply_snowy_region_filter(p[0], p[1], w["temperature"], float(q) * 100.0)
                     for (p, w), q in zip(live, probs)]
        return [{"lat": p[0], "lon": p[1], "risk": round(r, 2)} for (p, _), r in zip(live, risks)]

    def predict_batch(self, points: list[tuple[float, float]]) -> list[dict]:
        from ..weather.client import weather_client

        self._ensure_loaded()
        return self._score_points(points, weather_client.fetch_batch(points))

    def predict_heatmap(self, resolution: float = 0.5) -> list[dict]:
        from ..weather.client import model_weather_time, weather_client

        hour = model_weather_time()  # one hour for the whole map, even if it is built around midnight UTC
        day = hour + timedelta(hours=12)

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

        import time as _time

        self._ensure_loaded()
        scored = []
        for n, chunk in enumerate(chunks):
            if n and pause_s > 0 and not weather_client.is_blocked():
                _time.sleep(pause_s)
            scored.extend(self._score_points(chunk, weather_client.fetch_batch(chunk, hour), day))

        self.last_heatmap_weather_time = hour
        # Points without weather are left out; callers read this to say the map is incomplete.
        # Every scored point is kept, low scores included, so a blank cell always means "no data".
        self.last_heatmap_missing_points = len(grid) - len(scored)
        return scored


predictor = WildfirePredictor()
