"""The free limits of the outside services must hold, also with many visitors or a slow service.

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe -m unittest discover -s backend/tests -t .
"""
import tempfile
import threading
import time
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from backend import settings
from backend.main import app
from backend.middleware import rate_limit
from backend.routers import predict
from backend.services import satellite_provider as sp
from wildfire_engine.weather import client as wc

client = TestClient(app)


class SatelliteUnitsTests(unittest.TestCase):
    def test_estimate_grows_with_area_and_time(self):
        season = (date(2025, 10, 1), date(2025, 12, 31))
        self.assertAlmostEqual(sp._units(512, 512, *season), 92 / 5, places=1)
        self.assertGreater(sp._units(1000, 1000, *season), 3 * sp._units(512, 512, *season))
        self.assertEqual(sp._units(10, 10, date(2025, 1, 1), date(2025, 1, 2)), 1.0)

    def test_daily_and_monthly_limit_survive_a_restart(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.multiple(settings, SAT_DAILY_UNITS=100, SAT_MONTHLY_UNITS=150):
            path = Path(d) / "units.json"
            sp._DailyBudget(path).take(units=90)
            again = sp._DailyBudget(path)  # the server was restarted
            with self.assertRaises(sp.SatelliteBudgetExceeded):
                again.take(units=20)
            again.take(units=5)
            again._units["%s-%02d" % (date.today().isoformat()[:7], 99)] = 60  # another day of this month
            with self.assertRaises(sp.SatelliteBudgetExceeded):
                again.take(units=1)


class WeatherLimitTests(unittest.TestCase):
    def setUp(self):
        rate_limit.reset()
        predict._prediction_cache._data.clear()
        self.addCleanup(predict._prediction_cache._data.clear)

    def _answer(self, seconds, calls):
        def get(url, params=None, timeout=None):
            calls.append(1)
            time.sleep(seconds)
            r = mock.Mock(status_code=200)
            r.json.return_value = {"hourly": {"time": [params["start_hour"]], "temperature_2m": [25],
                                              "relative_humidity_2m": [40], "wind_speed_10m": [2]}}
            return r
        return get

    def test_same_place_is_looked_up_once(self):
        calls = []
        with mock.patch.object(wc.weather_client._session, "get", self._answer(0.3, calls)), \
                mock.patch.object(wc.weather_client, "_blocked_until", 0.0):
            threads = [threading.Thread(target=lambda: client.get("/api/v1/predict?lat=23.0&lon=80.0")) for _ in range(10)]
            [t.start() for t in threads]
            [t.join() for t in threads]
        self.assertEqual(len(calls), 1)

    def test_slow_service_does_not_collect_waiting_visitors(self):
        calls, c = [], wc.OpenMeteoClient()
        out = []

        def visitor(i):
            t0 = time.time()
            try:
                c.fetch_point(20 + i / 10, 78)
                out.append(("ok", time.time() - t0))
            except wc.WeatherUnavailable:
                out.append(("busy", time.time() - t0))
        with mock.patch.object(c._session, "get", self._answer(3, calls)):
            threads = [threading.Thread(target=visitor, args=(i,)) for i in range(20)]
            [t.start() for t in threads]
            [t.join() for t in threads]
        self.assertEqual(len(calls), 8)
        self.assertTrue(all(s < 2.8 for kind, s in out if kind == "busy"), out)

    def test_daily_number_of_places(self):
        calls, c = [], wc.OpenMeteoClient()
        with mock.patch.object(wc, "_POINTS_PER_DAY", 2), mock.patch.object(c._session, "get", self._answer(0, calls)):
            c.fetch_point(20, 78)
            c.fetch_point(21, 78)
            with self.assertRaises(wc.WeatherUnavailable):
                c.fetch_point(22, 78)
        self.assertEqual(len(calls), 2)


if __name__ == "__main__":
    unittest.main()
