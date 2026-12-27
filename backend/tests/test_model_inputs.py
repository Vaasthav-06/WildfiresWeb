"""The risk model must get what it was trained on: the weather of 12:00 UTC the day before and the EVI of the
month before. Until 27 Dec 2026 it got the weather of the moment, so the map rose and fell during the day.

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe -m unittest discover -s backend/tests -t .
"""
import json
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

import numpy as np
import requests

from wildfire_engine.inference.predictor import predictor
from wildfire_engine.weather import client as wc

ROOT = Path(__file__).resolve().parents[2]
UTC = timezone.utc


class WeatherHourTests(unittest.TestCase):
    def test_hour_is_noon_utc_of_the_day_before(self):
        for now in (datetime(2026, 12, 27, 0, 0, tzinfo=UTC), datetime(2026, 12, 27, 7, 21, tzinfo=UTC),
                    datetime(2026, 12, 27, 23, 59, tzinfo=UTC)):
            self.assertEqual(wc.model_weather_time(now), datetime(2026, 12, 26, 12, tzinfo=UTC))
        self.assertEqual(wc.model_weather_time(datetime(2027, 1, 1, 3, tzinfo=UTC)), datetime(2026, 12, 31, 12, tzinfo=UTC))

    def test_only_that_hour_is_asked_and_used(self):
        hour = datetime(2026, 12, 26, 12, tzinfo=UTC)
        reply = {"current": {"temperature_2m": 99}, "hourly": {
            "time": ["2026-12-26T11:00", "2026-12-26T12:00"], "temperature_2m": [10.0, 21.5],
            "relative_humidity_2m": [90, 44], "wind_speed_10m": [0.5, 2.5]}}
        c = wc.OpenMeteoClient()
        with mock.patch.object(c._session, "get") as get:
            get.return_value.json.return_value, get.return_value.status_code = reply, 200
            self.assertEqual(c.fetch_point(20, 78, hour), {"temperature": 21.5, "humidity": 44, "wind": 2.5})
            params = get.call_args.kwargs["params"]
            self.assertEqual((params["start_hour"], params["end_hour"], params["wind_speed_unit"]),
                             ("2026-12-26T12:00", "2026-12-26T12:00", "ms"))
            self.assertNotIn("current", params)

    def test_short_fault_is_tried_once_more(self):
        hour = datetime(2026, 12, 26, 12, tzinfo=UTC)
        ok = mock.Mock(status_code=200)
        ok.json.return_value = {"hourly": {"time": ["2026-12-26T12:00"], "temperature_2m": [20],
                                           "relative_humidity_2m": [40], "wind_speed_10m": [1]}}
        bad = mock.Mock(status_code=502)
        bad.raise_for_status.side_effect = requests.HTTPError(response=bad)
        c = wc.OpenMeteoClient()
        with mock.patch.object(wc, "_RETRY_PAUSE", 0), mock.patch.object(c._session, "get", side_effect=[bad, ok]):
            self.assertEqual(c.fetch_point(20, 78, hour)["temperature"], 20)
        with mock.patch.object(wc, "_RETRY_PAUSE", 0), mock.patch.object(c._session, "get", side_effect=[bad, bad]) as get:
            with self.assertRaises(wc.WeatherUnavailable):
                c.fetch_point(20, 78, hour)
            self.assertEqual(get.call_count, 2)

    def test_another_hour_or_a_gap_is_no_data(self):
        hour = datetime(2026, 12, 26, 12, tzinfo=UTC)
        good = {"time": ["2026-12-26T12:00"], "temperature_2m": [20], "relative_humidity_2m": [40], "wind_speed_10m": [1]}
        self.assertIsNotNone(wc._parse_hour({"hourly": good}, hour))
        self.assertIsNone(wc._parse_hour({"hourly": good | {"time": ["2026-12-27T12:00"]}}, hour))
        self.assertIsNone(wc._parse_hour({"hourly": good | {"wind_speed_10m": [None]}}, hour))
        self.assertIsNone(wc._parse_hour({}, hour))

    def test_browser_asks_for_the_same_hour(self):
        text = (ROOT / "frontend/src/lib/liveWeather.ts").read_text(encoding="utf-8")
        self.assertIn("now.getUTCDate() - 1, 12)", text)
        self.assertIn("start_hour=${hour}&end_hour=${hour}", text)
        self.assertNotIn("current=", text)


class VegetationMonthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        predictor._ensure_loaded()

    def test_month_before_is_used(self):
        grid = predictor._spatial_grid
        cells = grid[(grid.longitude <= 97.25) & (grid.longitude >= 68.25)].iloc[::500]  # cells past the edge use the nearest one
        with np.load(ROOT / "data/v2/evi_monthly_mean.npz") as f:
            evi, lat0, lon0, step = f["evi"], float(f["lat0"]), float(f["lon0"]), float(f["step"])
        self.assertEqual(evi.shape[0], 12)
        i = np.rint((cells.latitude.to_numpy(float) - lat0) / step).astype(int)
        j = np.rint((cells.longitude.to_numpy(float) - lon0) / step).astype(int)
        for day, month in ((datetime(2027, 1, 5), 12), (datetime(2027, 9, 5), 8)):
            want, got = evi[month - 1, i, j], predictor._evi_for(cells, day)
            ok = np.isfinite(want)
            self.assertGreater(ok.mean(), 0.9)
            np.testing.assert_array_equal(got[ok], want[ok])
            self.assertTrue(np.isfinite(got).all())  # an empty cell keeps the grid's own value

    def test_heatmap_uses_one_hour_and_day(self):
        hours = []

        def batch(points, hour=None):
            hours.append(hour)
            return [{"temperature": 25.0, "humidity": 40, "wind": 2.0}] * len(points)

        with mock.patch.object(wc.weather_client, "fetch_batch", batch), \
                mock.patch.dict("os.environ", {"HEATMAP_WEATHER_PAUSE_SECONDS": "0"}):
            points = predictor.predict_heatmap(0.5)
        self.assertGreater(len(points), 1000)
        self.assertEqual(set(hours), {predictor.last_heatmap_weather_time})


    def test_first_visitor_during_start_up_gets_a_complete_model(self):
        import importlib
        import threading
        import time
        pm = importlib.import_module("wildfire_engine.inference.predictor")  # the module; the package exports the object
        fresh, seen, real = pm.WildfirePredictor(), [], pm.pd.read_parquet

        def slow(*a, **k):
            time.sleep(0.5)
            return real(*a, **k)

        def visitor():
            time.sleep(0.1)  # arrives while the grid is still being read
            fresh._ensure_loaded()
            seen.append((fresh._spatial_grid is not None, fresh._evi is not None))
        with mock.patch.object(pm.pd, "read_parquet", slow):
            t = threading.Thread(target=visitor)
            t.start()
            fresh._ensure_loaded()
            t.join()
        self.assertEqual(seen, [(True, True)])


class HeatmapDayTests(unittest.TestCase):
    """The map depends only on the day: it is built once, kept for the day, and never shown when too old."""

    def _map(self, hours_old, weather, **more):
        from backend.routers import heatmap
        import time
        return mock.patch.multiple(heatmap, _heatmap_cache=[{"lat": 20.0, "lon": 78.1, "risk": 50.0}], _cache_missing=0,
                                   _cache_epoch=time.time() - hours_old * 3600, _cache_time="t", _cache_weather=weather, **more)

    def test_age_limit(self):
        from backend.routers import heatmap
        with self._map(29, "2026-12-26T12:00Z"):
            self.assertEqual(heatmap.current_map()[3], "2026-12-26T12:00Z")
        with self._map(31, "2026-12-26T12:00Z"):
            self.assertEqual(heatmap.current_map(), ([], "", 0, None))
        with self._map(29, None):  # made by the older method (weather of the moment): the shorter limit stays
            self.assertEqual(heatmap.current_points()[0], [])

    def test_not_built_again_during_the_day(self):
        from backend.routers import heatmap
        now = f"{wc.model_weather_time():%Y-%m-%dT%H:%MZ}"
        with self._map(5, now):
            wait = heatmap._seconds_until_new_weather()
            self.assertTrue(0 < wait <= 86400 + 600, wait)
        with self._map(5, "2020-01-01T12:00Z"):
            self.assertEqual(heatmap._seconds_until_new_weather(), 0)
        with mock.patch.object(heatmap, "_cache_missing", 3):
            self.assertEqual(heatmap._seconds_until_new_weather(), 0)


class ReserveFactsTests(unittest.TestCase):
    def test_both_copies_are_equal(self):
        a = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))
        b = json.loads((ROOT / "frontend/src/lib/regions.data.json").read_text(encoding="utf-8"))
        self.assertEqual(a, b)


class InventedZonesTests(unittest.TestCase):
    """The table still holds old rectangles that no source supports. The public zone routes must leave them out."""

    def test_public_zone_routes_ask_for_a_real_source(self):
        from fastapi.testclient import TestClient
        from backend.main import app
        from backend.routers import gis
        asked = []

        def fake(sql, params=None):
            asked.append(" ".join(sql.split()))
            return [{"id": 1, "name": "x", "type": "reserve", "geojson": "null"}] if "FROM zones z WHERE z.id" in asked[-1] else []

        gis._cache._data.clear()
        with mock.patch.object(gis, "query_strict", fake):
            c = TestClient(app)
            for path in ("map-data", "pois", "zones/1"):
                self.assertEqual(c.get(f"/api/v1/gis/{path}").status_code, 200)
        gis._cache._data.clear()
        self.assertEqual(len(asked), 4)
        for sql in asked:
            self.assertIn("metadata->>'real_source' IS NOT NULL", sql)


if __name__ == "__main__":
    unittest.main()
