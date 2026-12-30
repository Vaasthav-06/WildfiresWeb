"""Regression tests: correct data labels, and behaviour while NASA, Copernicus or the database is down.

Offline: every outside service is replaced by a stand-in. Run from WILDFIRE_WEB:
    venv\\Scripts\\python.exe -m unittest backend.tests.test_reliability
"""
import json
import threading
import time
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest import mock

from backend.tests.test_production import ROOT, client, settings  # sets the offline environment first
from backend.middleware import rate_limit
from backend.services import database, geofence_live as gl, satellite_provider as sp


def _row(lat, lon, hours_ago, conf="nominal", frp=5.0):
    t = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return {"lat": lat, "lon": lon, "time_utc": t.isoformat().replace("+00:00", "Z"), "source": "VIIRS_NOAA20_NRT",
            "satellite": "N20", "instrument": "VIIRS", "confidence": conf, "frp_mw": frp, "daynight": "day",
            "pixel_km": 0.16, "brightness_k": 330.0}


IN_CORBETT, IN_CORBETT_NO_FRP = (29.55, 78.85), (29.56, 78.90)
CENTRAL_INDIA, NEPAL, BANGLADESH = (22.0, 79.0), (28.2, 84.0), (24.0, 90.3)


class _Firms(unittest.TestCase):
    """Base: NASA FIRMS answers with `rows`, fails, or hangs."""

    def setUp(self):
        rate_limit.reset()
        for p in (mock.patch.dict("os.environ", {"FIRMS_API_KEY": "test"}),):
            p.start()
            self.addCleanup(p.stop)
        self._forget()
        self.addCleanup(self._forget)

    def _forget(self):
        from backend.services import firms
        gl._cache.update(at=0.0, data=None)
        gl._retry_at, gl._download = 0.0, None
        gl._live_memo.clear()
        firms._memo.clear()

    def feed(self, *rows):
        self._forget()
        p = mock.patch.object(gl, "_fetch_source",
                              lambda key, source: ([dict(r) for r in rows] if source == "VIIRS_NOAA20_NRT" else [], None))
        p.start()
        self.addCleanup(p.stop)

    def broken(self, seconds=0.0):
        def fail(key, source):
            time.sleep(seconds)
            return [], "request failed"
        self._forget()
        p = mock.patch.object(gl, "_fetch_source", fail)
        p.start()
        self.addCleanup(p.stop)


class FireCountTests(_Firms):
    def test_only_fires_in_india_are_counted(self):
        self.feed(_row(*CENTRAL_INDIA, 2), _row(*NEPAL, 2), _row(*BANGLADESH, 2))
        self.assertEqual(client.get("/api/v1/firms").json()["count"], 1)
        body = client.get("/api/v1/geofence/fires?days=1").json()
        self.assertEqual(body["india_total"], 1)
        self.assertEqual(body["sources"][0]["detections_india"], 1)
        self.assertFalse(body["sources"][0]["no_data"])
        self.assertTrue(body["sources"][1]["no_data"])  # an empty feed is "no data", not "no fires"

    def test_only_last_24_hours(self):
        self.feed(_row(*CENTRAL_INDIA, 23), _row(*CENTRAL_INDIA, 25))
        self.assertEqual(client.get("/api/v1/firms").json()["count"], 1)

    def test_watch_ring_is_5_km(self):
        ring = 29.6883 + 3 / 110.574  # 3 km north of the park's highest latitude
        self.feed(_row(*IN_CORBETT, 1), _row(ring, 78.80, 1), _row(29.95, 78.85, 1))
        body = client.get("/api/v1/geofence/fires?days=1").json()
        for d in body["detections"]:
            self.assertTrue(d["status"] == "inside" or 0 < d["distance_km"] <= 5, d)
        self.assertEqual(sum(d["status"] == "inside" and (d["lat"], d["lon"]) == IN_CORBETT for d in body["detections"]), 1)
        self.assertFalse([d for d in body["detections"] if d["lat"] == 29.95])


class AlertTests(_Firms):
    def test_satellite_time_and_missing_power(self):
        self.feed(_row(*IN_CORBETT, 3), _row(*IN_CORBETT_NO_FRP, 5, frp=None), _row(*CENTRAL_INDIA, 1))
        body = client.get("/api/v1/alerts").json()
        self.assertTrue(body["available"])
        self.assertEqual([a["zone_id"] for a in body["alerts"]], ["corbett", "corbett"])
        age = datetime.now(timezone.utc) - datetime.fromisoformat(body["alerts"][0]["detected_at"].replace("Z", "+00:00"))
        self.assertAlmostEqual(age.total_seconds() / 3600, 3, delta=0.1)
        self.assertEqual([a["frp_reported"] for a in body["alerts"]], [True, False])

    def test_alert_ends_after_24_hours(self):
        self.feed(_row(*IN_CORBETT, 23.9))
        self.assertEqual(client.get("/api/v1/alerts").json()["total"], 1)
        with gl._cache_lock:  # the same download, a quarter of an hour later
            for r in gl._cache["data"]["rows"]:
                r["time_utc"] = _row(0, 0, 24.2)["time_utc"]
        gl._live_memo.clear()
        self.assertEqual(client.get("/api/v1/alerts").json()["total"], 0)

    def test_alerts_agree_with_reserve_page(self):
        self.feed(_row(*IN_CORBETT, 3), _row(26.905, 80.985, 2), _row(29.45, 78.75, 2))
        page = client.get("/api/v1/geofence/fires?days=1").json()
        alerts = client.get("/api/v1/alerts/summary").json()["zones"]
        self.assertEqual({r["region_id"]: r["inside"] for r in page["regions"]},
                         {z["zone_id"]: z["alert_count"] for z in alerts})
        self.assertIn("kukrail", {z["zone_id"] for z in alerts})

    def test_nasa_down_is_never_shown_as_clear(self):
        self.broken()
        self.assertFalse(client.get("/api/v1/firms").json()["available"])
        self.assertFalse(client.get("/api/v1/alerts").json()["available"])
        summary = client.get("/api/v1/alerts/summary").json()
        self.assertEqual({z["status"] for z in summary["zones"]}, {"unknown"})
        self.assertEqual(client.get("/api/v1/geofence/fires").status_code, 503)

    def test_very_old_copy_is_not_shown_as_live(self):
        self.feed(_row(*IN_CORBETT, 1))
        client.get("/api/v1/alerts")
        with gl._cache_lock:
            gl._cache["at"] -= gl.MAX_AGE_SECONDS + 1
        gl._live_memo.clear()
        with mock.patch.object(gl, "_fetch_source", lambda k, s: ([], "request failed")):
            self.assertFalse(client.get("/api/v1/alerts").json()["available"])


class SlowNasaTests(_Firms):
    def test_visitors_do_not_queue_behind_a_hanging_download(self):
        self.broken(seconds=2.0)
        took = []

        def visit():
            t = time.perf_counter()
            with self.assertRaises(gl.FirmsUnavailable):
                gl.live_fires(1)
            took.append(time.perf_counter() - t)

        with mock.patch.object(gl, "FIRST_WAIT_SECONDS", 0.5):
            threads = [threading.Thread(target=visit) for _ in range(10)]
            [t.start() for t in threads]
            [t.join() for t in threads]
            self.assertLess(max(took), 1.5)
            t = time.perf_counter()  # the first wait is over: later visitors get an answer at once
            with self.assertRaises(gl.FirmsUnavailable):
                gl.live_fires(1)
            self.assertLess(time.perf_counter() - t, 0.2)


class ScorePointTests(unittest.TestCase):
    def test_every_scored_point_is_inside_its_reserve(self):
        from shapely.geometry import Point, shape
        from backend.routers.region_analysis import SCORE_POINTS
        self.assertEqual(set(SCORE_POINTS), {"corbett", "similipal", "jyotikuchi", "laisong", "kukrail"})
        for rid, (lat, lon) in SCORE_POINTS.items():
            gj = json.loads((ROOT / "frontend/public/gis/boundaries" / f"{rid}_boundary.geojson").read_text(encoding="utf-8"))
            self.assertTrue(shape(gj["features"][0]["geometry"]).contains(Point(lon, lat)), rid)

    def test_frontend_uses_the_same_region_facts(self):
        a = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))
        b = json.loads((ROOT / "frontend/src/lib/regions.data.json").read_text(encoding="utf-8"))
        self.assertEqual(a, b)

    def test_weather_notes_use_only_weather_the_model_gets(self):
        q = "temperature=36&humidity=20&wind=9"
        body = client.get(f"/api/v1/region-analysis/corbett?{q}").json()
        self.assertEqual({n["feature"] for n in body["feature_importance"]}, {"VPD", "Temperature", "Humidity", "Wind"})
        self.assertEqual(body["coordinates"], {"lat": 29.55, "lon": 78.85})
        point = client.get(f"/api/v1/predict?lat=29.55&lon=78.85&{q}").json()
        self.assertAlmostEqual(body["risk"]["probability"], point["wildfire_risk"], places=2)


class _Answer:
    def __init__(self, status, body=None):
        self.status_code, self._body, self.text, self.headers = status, body or {}, "", {}

    def json(self):
        return self._body


class SatelliteMessageTests(unittest.TestCase):
    """A Copernicus failure must never be reported as "too cloudy"."""
    AREA = {"south": 22.0, "west": 79.0, "north": 22.1, "east": 79.1}

    def setUp(self):
        rate_limit.reset()
        provider = sp.SentinelHubProvider()
        provider.client_id = provider.client_secret = "test"
        self.patch(sp.SentinelHubProvider, "_get_token", lambda self: "token")
        self.patch(sp, "_provider", provider)
        self.patch(sp.budget, "_path", None)  # tests must not count against the real allowance
        self.patch(sp.budget, "_units", {})
        self.patch(sp, "_cache_read", lambda name: None)
        self.patch(sp, "_cache_write", lambda name, value: None)

    def patch(self, target, name, value):
        p = mock.patch.object(target, name, value)
        p.start()
        self.addCleanup(p.stop)

    def ask(self, status, body=None):
        with mock.patch("requests.post", return_value=_Answer(status, body)):
            return client.post("/api/v1/deforestation/analyze-area", json=self.AREA)

    def test_service_down(self):
        r = self.ask(500)
        self.assertEqual(r.status_code, 503)
        self.assertIn("cannot be reached", r.json()["detail"])

    def test_usage_limit(self):
        r = self.ask(429)
        self.assertEqual(r.status_code, 503)
        self.assertIn("usage limit", r.json()["detail"])

    def test_really_no_clear_images(self):
        r = self.ask(200, {"data": []})
        self.assertEqual(r.status_code, 502)
        self.assertIn("no clear images", r.json()["detail"])

    def test_scan_with_database_down(self):
        r = client.post("/api/v1/monitoring/scan", json={"zone_id": 1})
        self.assertEqual((r.status_code, r.json()["detail"]), (503, "Database unavailable"))

    def test_queue_is_short(self):
        self.patch(sp, "_SLOTS", threading.BoundedSemaphore(1))
        self.patch(sp, "_MAX_WAITING", 0)
        with sp.scan_slot():
            with self.assertRaises(sp.SatelliteBusy):
                with sp.scan_slot():
                    pass
        with sp.scan_slot():  # free again
            pass


class DatabaseBreakerTests(unittest.TestCase):
    def setUp(self):
        for target, name, value in ((database, "breaker", database._Breaker()), (database, "_pool", None)):
            p = mock.patch.object(target, name, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch.dict("os.environ", {"DATABASE_URL": "postgresql://x:x@127.0.0.1:1/x"})
        p.start()
        self.addCleanup(p.stop)

    def test_fails_fast_after_the_first_timeout(self):
        import psycopg2
        calls = []

        def slow(*a, **k):
            calls.append(1)
            time.sleep(0.5)
            raise psycopg2.OperationalError("timeout expired")

        with mock.patch("psycopg2.connect", slow):
            took = []

            def ask():
                t = time.perf_counter()
                with self.assertRaises(database.DatabaseUnavailable):
                    database.query_strict("SELECT 1")
                took.append(time.perf_counter() - t)

            threads = [threading.Thread(target=ask) for _ in range(20)]
            [t.start() for t in threads]
            [t.join() for t in threads]
            self.assertLess(max(took), 1.5)
            self.assertEqual(len(calls), 1)

    def test_comes_back_by_itself(self):
        b = database.breaker
        b.result(False)
        self.assertTrue(b.is_down())
        with mock.patch.object(b, "_down_until", time.monotonic() - 1):
            b.before_connect()          # one request may try again ...
            self.assertTrue(b.is_down())  # ... while the others still fail fast
            b.result(True)
            self.assertFalse(b.is_down())


class ReportTests(unittest.TestCase):
    def setUp(self):
        rate_limit.reset()

    def test_vegetation_report_during_outage(self):
        r = client.get("/api/v1/reports/deforestation")
        self.assertEqual(r.status_code, 503)
        self.assertIn("database", r.json()["detail"])

    def test_fire_report_still_works_without_database(self):
        r = client.get("/api/v1/reports/fire-risk")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.content.startswith(b"%PDF"))

    def test_too_few_years_is_not_called_stable(self):
        from backend.services import report_service as rs
        seen = []
        rows = {"Test": [{"year": 2024, "ndvi": 0.6, "cover": 80}]}
        with mock.patch.object(rs, "_vegetation_series", lambda z: rows), \
                mock.patch.object(rs, "_table", lambda pdf, head, body, w=None: seen.extend(body)):
            rs.generate_deforestation_pdf()
        self.assertEqual(seen[0][-1], "TOO FEW YEARS")


class ReviewFindingsTests(_Firms):
    def test_empty_feed_alone_is_not_all_clear(self):
        """Three feeds fail and the fourth answers without any data: nobody can say that the reserves are safe."""
        def fetch(key, source):
            return ([], None) if source == "VIIRS_SNPP_NRT" else ([], "request failed")
        self._forget()
        with mock.patch.object(gl, "_fetch_source", fetch):
            body = client.get("/api/v1/alerts/summary").json()
        self.assertFalse(body["available"])
        self.assertEqual({z["status"] for z in body["zones"]}, {"unknown"})

    def test_query_over_the_time_limit_runs_once(self):
        import psycopg2.errors
        from backend.services import database
        pool, cur = mock.MagicMock(), mock.MagicMock()
        cur.execute.side_effect = psycopg2.errors.QueryCanceled("time limit")
        pool.getconn.return_value.cursor.return_value.__enter__.return_value = cur
        with self.assertRaises(psycopg2.errors.QueryCanceled):
            database._run(pool, "SELECT 1", None, "all")
        self.assertEqual(cur.execute.call_count, 1)
        pool.discard_idle.assert_not_called()

    def test_waiting_time_is_readable(self):
        from backend.middleware.rate_limit import too_many
        self.assertIn("in 45 seconds", too_many(45).detail)
        self.assertIn("in 20 hours", too_many(72_000).detail)


class PublicInfoTests(unittest.TestCase):
    def test_model_info_hides_server_paths(self):
        body = client.get("/api/v1/model-info").json()
        self.assertNotIn("model_path", body)
        self.assertNotIn("every 3 hours", json.dumps(body))
        self.assertEqual(len(body["risk_tiers"]), 8)

    def test_unpublished_paper_results_are_not_sent(self):
        body = client.get("/api/v1/model-info").json()
        for key in ("paper", "benchmarks", "sensitivity", "served_model", "test_set", "lozo", "sampling", "ablation", "shap", "monthly", "metrics"):
            self.assertNotIn(key, body)

    def test_old_heatmap_is_explained(self):
        from backend.routers import heatmap
        with mock.patch.multiple(heatmap, _heatmap_cache=[{"lat": 20.0, "lon": 78.1, "risk": 50.0}],
                                 _cache_weather=None, _cache_epoch=time.time() - heatmap.MAX_STALE_SECONDS - 1, _cache_time="2026-01-01T00:00:00+00:00"):
            body = client.get("/api/v1/heatmap").json()
        self.assertEqual((body["points"], body["expired_at"]), ([], "2026-01-01T00:00:00+00:00"))

    def test_snapshot_survives_a_restart_without_internet(self):
        import tempfile
        from pathlib import Path
        from backend.routers import heatmap
        snap = {"points": [{"lat": 22.0, "lon": 78.1, "risk": 50.0}], "generated_at": "now", "epoch": time.time(), "missing": 0}
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.multiple(heatmap, _CACHE_FILE=Path(d) / "heatmap.json", _heatmap_cache=[], _cache_epoch=0.0, _cache_time="", _cache_missing=0):
            with mock.patch.object(heatmap.requests, "get") as get:
                get.return_value.json.return_value = snap
                self.assertTrue(heatmap._load_snapshot())
            heatmap._heatmap_cache, heatmap._cache_epoch = [], 0.0  # a new process ...
            heatmap._load_saved()                                    # ... starts from the saved file
            self.assertEqual(heatmap.current_points()[0], snap["points"])

    def test_absurd_years_are_refused(self):
        for year in (0, 9999, 2**31, 10**30):
            r = client.post("/api/v1/monitoring/scan", json={"zone_id": 1, "before_year": year, "after_year": 2024})
            self.assertEqual(r.status_code, 422, year)
        r = client.post("/api/v1/monitoring/scan", json={"zone_id": 1, "before_year": 2012, "after_year": 2024})
        self.assertIn("Sentinel-2 images start", r.json()["detail"])  # a sentence the page can show

    def test_periods_are_checked(self):
        for start, end in ((date(2010, 1, 1), date(2010, 2, 1)), (date(2024, 2, 1), date(2024, 1, 1)), (date(2020, 1, 1), date(2022, 1, 1))):
            with self.assertRaises(ValueError):
                sp.validate_period(start, end, "Period")


if __name__ == "__main__":
    unittest.main()
