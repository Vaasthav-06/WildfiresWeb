"""Production-readiness checks for the API. They run offline: no database, no NASA/Open-Meteo/Copernicus calls.

Run from WILDFIRE_WEB:
    venv\\Scripts\\python.exe -m unittest discover -s backend/tests -t .
"""
import os
import subprocess
import sys
import unittest
import warnings
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]

# Set before the app is imported (load_dotenv does not override variables that already exist).
os.environ.update({
    "DATABASE_URL": "", "FIRMS_API_KEY": "", "SENTINEL_HUB_CLIENT_ID": "", "SENTINEL_HUB_CLIENT_SECRET": "",
    "JWT_SECRET": "test-secret-that-is-long-enough-for-hs256-0123456789",
    "APP_ENV": "", "RAG_ENABLED": "0", "TRUST_X_FORWARDED_FOR": "0",
})
sys.path.insert(0, str(ROOT))
warnings.filterwarnings("ignore")

from fastapi.testclient import TestClient  # noqa: E402

from backend import settings  # noqa: E402
from backend.main import app  # noqa: E402
from backend.middleware import rate_limit  # noqa: E402
from backend.services import auth_service  # noqa: E402

client = TestClient(app)  # no "with": the lifespan (background workers) does not run


def _run_python(code: str, **env) -> subprocess.CompletedProcess:
    full_env = {**os.environ, **env}
    return subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=full_env, capture_output=True, text=True, timeout=300)


class SettingsTests(unittest.TestCase):
    def test_production_refuses_missing_secret(self):
        r = _run_python("import backend.settings", APP_ENV="production", JWT_SECRET="")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("JWT_SECRET", r.stderr)

    def test_comment_is_never_used_as_the_secret(self):
        r = _run_python("import backend.settings", APP_ENV="production", JWT_SECRET="# required: 64 random characters, see the guide")
        self.assertNotEqual(r.returncode, 0)

    def test_server_settings_file_has_no_comment_after_a_value(self):
        # Docker Compose reads "KEY=   # text" as KEY="# text"; that once broke every API address.
        lines = (ROOT / "deploy/server/.env.server.example").read_text(encoding="utf-8").splitlines()
        self.assertEqual([l for l in lines if "=" in l and not l.startswith("#") and "#" in l], [])

    def test_missing_secret_outside_production_is_random(self):
        r = _run_python("from backend import settings; print(len(settings.JWT_SECRET), settings.JWT_SECRET)",
                        APP_ENV="", JWT_SECRET="")
        self.assertEqual(r.returncode, 0, r.stderr)
        length, secret = r.stdout.split()
        self.assertGreaterEqual(int(length), 32)
        self.assertNotEqual(secret, "dev-secret-change-in-production")

    def test_production_turns_api_docs_off(self):
        code = ("import warnings; warnings.filterwarnings('ignore'); from backend.main import app; "
                "print(app.openapi_url, app.docs_url)")
        r = _run_python(code, APP_ENV="production", JWT_SECRET="x" * 40)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.split()[-2:], ["None", "None"])


class AuthTests(unittest.TestCase):
    def setUp(self):
        rate_limit.reset()

    def test_refresh_token_is_not_an_access_token(self):
        refresh = auth_service.create_refresh_token(1)
        access = auth_service.create_access_token(1, "admin")
        self.assertIsNone(auth_service.decode_token(refresh, "access"))
        self.assertIsNone(auth_service.decode_token(access, "refresh"))
        self.assertEqual(auth_service.decode_token(access, "access")["sub"], "1")
        r = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {refresh}"})
        self.assertEqual(r.status_code, 401)

    def test_forged_token_rejected(self):
        from jose import jwt
        forged = jwt.encode({"sub": "1", "role": "admin", "type": "access"}, "dev-secret-change-in-production",
                            algorithm="HS256")
        r = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {forged}"})
        self.assertEqual(r.status_code, 401)

    def test_login_reports_database_outage(self):
        r = client.post("/api/v1/auth/login", json={"email": "a@b.co", "password": "whatever"})
        self.assertEqual(r.status_code, 503)

    def test_login_lockout_after_failures(self):
        with mock.patch("backend.routers.auth.authenticate_user", return_value=None):
            codes = [client.post("/api/v1/auth/login", json={"email": "x@y.in", "password": "bad"}).status_code
                     for _ in range(settings.LOGIN_MAX_FAILURES + 1)]
        self.assertEqual(codes[:-1], [401] * settings.LOGIN_MAX_FAILURES)
        self.assertEqual(codes[-1], 429)

    def test_admin_routes_need_login(self):
        for method, path in [("get", "/api/v1/admin/zones"), ("get", "/api/v1/auth/users"),
                             ("post", "/api/v1/monitoring/scan-all"), ("get", "/api/v1/monitoring/encroachment/1")]:
            self.assertEqual(getattr(client, method)(path).status_code, 401, path)

    def test_user_update_rejects_unknown_role(self):
        from pydantic import ValidationError
        from backend.schemas.auth_schemas import UserUpdate
        with self.assertRaises(ValidationError):
            UserUpdate(role="superuser")
        with self.assertRaises(ValidationError):
            UserUpdate(password_hash="x")


class ZoneShapeTests(unittest.TestCase):
    def test_zone_geojson_checked(self):
        from pydantic import ValidationError
        from backend.schemas.auth_schemas import ZoneCreate
        square = {"type": "Polygon", "coordinates": [[[78, 20], [79, 20], [79, 21], [78, 21], [78, 20]]]}
        self.assertEqual(ZoneCreate(name="a", type="reserve", geojson=square).geojson, square)
        self.assertIsNone(ZoneCreate(name="a", type="reserve").geojson)
        bad = [
            {"type": "Point", "coordinates": [78, 20]},                                      # not an area
            {"type": "Polygon", "coordinates": [[[8000000, 2000000], [8100000, 2000000],
                                                 [8100000, 2100000], [8000000, 2000000]]]},  # metres, not degrees
            {"type": "Polygon", "coordinates": [[[78, 20], [79, 21], [79, 20], [78, 21], [78, 20]]]},  # self-crossing
            {"type": "Polygon", "coordinates": "x"},                                         # unreadable
        ]
        for g in bad:
            with self.assertRaises(ValidationError, msg=str(g)[:60]):
                ZoneCreate(name="a", type="reserve", geojson=g)


class InputAndLimitTests(unittest.TestCase):
    def setUp(self):
        rate_limit.reset()

    def test_chat_length_cap(self):
        self.assertEqual(client.post("/api/v1/chat", json={"message": "x" * 1001}).status_code, 422)

    def test_chat_rate_limit(self):
        codes = [client.post("/api/v1/chat", json={"message": "hello"}).status_code
                 for _ in range(settings.RATE_CHAT_PER_MIN + 1)]
        self.assertTrue(all(c == 200 for c in codes[:-1]), codes)
        self.assertEqual(codes[-1], 429)
        r = client.post("/api/v1/chat", json={"message": "hello"})
        self.assertIn("Retry-After", r.headers)

    def test_chat_message_when_disabled_is_honest(self):
        body = client.post("/api/v1/chat", json={"message": "what is VPD"}).json()
        self.assertIn("not available on this server", body["answer"])
        self.assertNotIn("free tier", body["answer"])

    def test_predict_coordinates_checked(self):
        self.assertEqual(client.get("/api/v1/predict?lat=123&lon=80").status_code, 422)

    def test_report_language_checked(self):
        self.assertEqual(client.get("/api/v1/reports/fire-risk?lang=xx").status_code, 422)

    def test_tile_coordinates_checked(self):
        self.assertEqual(client.get("/api/v1/encroachment/corbett/tiles/index/2023/ndvi/25/1/1.png").status_code, 422)
        self.assertEqual(client.get("/api/v1/encroachment/corbett/tiles/index/2023/ndvi/3/9/1.png").status_code, 404)

    def test_hit_counts_per_client(self):
        self.assertEqual(rate_limit.hit("t", "a", 2, 60), 0)
        self.assertEqual(rate_limit.hit("t", "a", 2, 60), 0)
        self.assertGreater(rate_limit.hit("t", "a", 2, 60), 0)
        self.assertEqual(rate_limit.hit("t", "b", 2, 60), 0)


class DatabaseOutageTests(unittest.TestCase):
    def test_public_db_routes_return_503_not_empty(self):
        for path in ["/api/v1/gis/map-data", "/api/v1/gis/pois", "/api/v1/gis/zones/1",
                     "/api/v1/monitoring/history", "/api/v1/monitoring/zone/1", "/api/v1/deforestation/zones"]:
            self.assertEqual(client.get(path).status_code, 503, path)

    def test_ready_without_database(self):
        r = client.get("/ready")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["checks"]["database"], {"configured": False, "ok": None})


class _FakeCursor:
    def __init__(self, conn):
        self.conn = conn
        self.rowcount = 1

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, sql, params=None):
        if self.conn.dead:
            import psycopg2
            raise psycopg2.OperationalError("SSL connection has been closed unexpectedly")

    def fetchall(self):
        return [{"ok": 1}]


class _FakeConn:
    def __init__(self, dead=False):
        self.dead, self.closed = dead, 0

    def cursor(self, cursor_factory=None):
        return _FakeCursor(self)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        self.closed = 1


class PoolTests(unittest.TestCase):
    def _pool(self, maxconn=3):
        from backend.services import database
        pool = database._Pool("postgresql://unused", maxconn)
        pool._connect = lambda: _FakeConn()
        return database, pool

    def test_dead_idle_connections_are_replaced(self):
        database, pool = self._pool()
        dead = [_FakeConn(dead=True) for _ in range(3)]
        for c in dead:
            pool._slots.acquire()
            pool.putconn(c)
        rows = database._run(pool, "SELECT 1 AS ok", None, "all")
        self.assertEqual(rows, [{"ok": 1}])
        self.assertTrue(all(c.closed for c in dead))

    def test_stale_idle_connection_not_reused(self):
        database, pool = self._pool()
        old = _FakeConn()
        pool._idle.append((old, 0.0))  # returned long ago
        conn = pool.getconn()
        self.assertIsNot(conn, old)
        self.assertTrue(old.closed)
        pool.putconn(conn)

    def test_waits_instead_of_failing_when_busy(self):
        database, pool = self._pool(maxconn=1)
        held = pool.getconn()
        with mock.patch.object(settings, "DB_POOL_WAIT_SECONDS", 1):
            with self.assertRaises(database.PoolTimeout):
                pool.getconn()
        pool.putconn(held)
        self.assertIsNotNone(pool.getconn())


class OutsideServiceFailureTests(unittest.TestCase):
    """What visitors get when NASA FIRMS or Open-Meteo cannot be used (never made-up values)."""

    def setUp(self):
        rate_limit.reset()

    def test_firms_key_missing(self):
        r = client.get("/api/v1/firms")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {"detections": [], "updated": "", "count": 0, "available": False})
        r = client.get("/api/v1/geofence/fires?days=2")
        self.assertEqual(r.status_code, 503)
        self.assertIn("FIRMS_API_KEY", r.json()["detail"])
        self.assertEqual(client.get("/ready").json()["checks"]["firms"]["configured"], False)

    def test_weather_blocked(self):
        import time
        from wildfire_engine.weather.client import model_weather_time, weather_client
        from backend.routers.predict import _prediction_cache
        from backend.routers.region_analysis import _region_cache
        _prediction_cache._data.clear()
        _region_cache._data.clear()
        with mock.patch.object(weather_client, "_blocked_until", time.monotonic() + 600):
            r = client.get("/api/v1/predict?lat=23.0&lon=80.0")
            self.assertEqual(r.status_code, 503)
            self.assertIn("Weather data is unavailable", r.json()["detail"])
            self.assertEqual(client.get("/api/v1/region-analysis/kukrail").status_code, 503)
            # The browser's own readings (fallback in lib/liveWeather.ts) still give a real prediction.
            r = client.get("/api/v1/predict?lat=23.0&lon=80.0&temperature=31&humidity=40&wind=3")
            self.assertEqual(r.status_code, 200, r.text)
            self.assertIn("wildfire_risk", r.json())
        self.assertIsNone(_prediction_cache.get((23.0, 80.0, model_weather_time())))  # visitor readings are never cached


class SatelliteBudgetTests(unittest.TestCase):
    def test_daily_budget(self):
        from backend.services.satellite_provider import SatelliteBudgetExceeded, _DailyBudget
        b = _DailyBudget()
        with mock.patch.object(settings, "SAT_DAILY_BUDGET", 2):
            b.take()
            b.take()
            with self.assertRaises(SatelliteBudgetExceeded):
                b.take()
            self.assertEqual(b.status(), {"used_today": 2, "daily_budget": 2})


class DataLabelTests(unittest.TestCase):
    def test_region_labels_match_map_bands(self):
        from backend.routers.region_analysis import risk_label
        from wildfire_engine.config.settings import RISK_TIERS
        for key, (lo, hi) in RISK_TIERS.items():
            name = key.replace("_", " ").title()
            self.assertEqual(risk_label(lo * 100), name)
            self.assertEqual(risk_label(min(hi, 1.0) * 100 - 0.01), name)
        self.assertEqual(risk_label(100), "Extreme")


class HeaderTests(unittest.TestCase):
    def test_security_headers(self):
        r = client.get("/health")
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")
        self.assertEqual(r.headers["x-frame-options"], "DENY")
        self.assertIn("referrer-policy", r.headers)


if __name__ == "__main__":
    unittest.main()
