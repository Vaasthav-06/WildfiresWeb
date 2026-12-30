"""Checks for the institute server: the backup way of making the daily map, the login, and the server's settings files.

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe -m unittest discover -s backend/tests -t .
"""
import re
import time
import unittest
from pathlib import Path
from unittest import mock

from backend.tests.test_production import client  # noqa: F401  (sets the test environment first)
from backend.middleware import rate_limit
from backend.routers import heatmap
from backend.services import auth_service
from wildfire_engine.weather import client as wc

ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "deploy" / "server"


class SelfBuildTests(unittest.TestCase):
    """HEATMAP_SELF_BUILD_AFTER_HOURS: the server makes the map itself when the published one is missing."""

    def _state(self, hours_after_midnight: float, weather: str | None, after: int = 10, **more):
        midnight = wc.model_weather_time().timestamp() + 12 * 3600
        now = midnight + hours_after_midnight * 3600
        points = [{"lat": 20.0, "lon": 78.1, "risk": 50.0}]
        return mock.patch.multiple(heatmap, SELF_BUILD_AFTER_HOURS=after, _next_self_build=0.0, _cache_missing=0,
                                   _heatmap_cache=points, _cache_epoch=now - 3600, _cache_weather=weather, **more), \
            mock.patch.object(heatmap.time, "time", return_value=now)

    def test_only_when_late_missing_and_switched_on(self):
        today = f"{wc.model_weather_time():%Y-%m-%dT%H:%MZ}"
        old = "2020-01-01T12:00Z"
        for hours, weather, after, expected in ((11, old, 10, True), (9, old, 10, False), (11, today, 10, False), (11, old, 0, False)):
            state, clock = self._state(hours, weather, after)
            with state, clock:
                self.assertEqual(heatmap._self_build_due(), expected, (hours, weather, after))

    def test_off_unless_set(self):
        self.assertEqual(heatmap.SELF_BUILD_AFTER_HOURS, 0)

    def test_failed_try_waits_hours_and_keeps_the_old_map(self):
        state, clock = self._state(11, "2020-01-01T12:00Z")
        with state, clock, mock.patch.object(heatmap, "_load_snapshot", return_value=True), \
                mock.patch.object(heatmap, "_refresh_cache", return_value=False) as build:
            self.assertEqual(heatmap._follow_snapshot(), heatmap.SNAPSHOT_POLL_SECONDS)
            heatmap._follow_snapshot()
            self.assertEqual(build.call_count, 1)  # the second round does not ask Open-Meteo again
            self.assertEqual(len(heatmap._heatmap_cache), 1)


class LoginTests(unittest.TestCase):
    USER = {"id": 1, "email": "a@b.in", "role": "admin", "full_name": None, "is_active": True, "created_at": None,
            "last_login": None, "password_hash": auth_service.hash_password("right-password")}

    def setUp(self):
        rate_limit.reset()

    def test_unknown_address_takes_as_long_as_a_known_one(self):
        # The password check is the slow part; it must run in both cases.
        for rows in ([], [self.USER], [self.USER | {"is_active": False}]):
            with mock.patch.object(auth_service, "query_strict", return_value=rows), \
                    mock.patch.object(auth_service, "verify_password", return_value=False) as check:
                self.assertIsNone(auth_service.authenticate_user("a@b.in", "wrong"))
                self.assertEqual(check.call_count, 1)

    def test_right_password_and_closed_account(self):
        with mock.patch.object(auth_service, "query_strict", return_value=[self.USER]), mock.patch.object(auth_service, "execute"):
            self.assertEqual(auth_service.authenticate_user("A@b.in ", "right-password")["id"], 1)
        with mock.patch.object(auth_service, "query_strict", return_value=[self.USER | {"is_active": False}]):
            self.assertIsNone(auth_service.authenticate_user("a@b.in", "right-password"))
        with mock.patch.object(auth_service, "query_strict", return_value=[]):
            self.assertIsNone(auth_service.authenticate_user("a@b.in", "no such user"))

    def test_strange_passwords_are_wrong_not_an_error(self):
        with mock.patch.object(auth_service, "query_strict", return_value=[self.USER]):
            for password in ("a\x00b", "é" * 128, ""):
                r = client.post("/api/v1/auth/login", json={"email": "a@b.in", "password": password})
                self.assertEqual(r.status_code, 401, repr(password))

    def test_expired_token_is_refused(self):
        import jwt
        old = jwt.encode({"sub": "1", "type": "access", "iat": int(time.time()) - 7200, "exp": int(time.time()) - 3600},
                         auth_service.JWT_SECRET, algorithm="HS256")
        self.assertIsNone(auth_service.decode_token(old))
        unsigned = jwt.encode({"sub": "1", "type": "access"}, None, algorithm="none")
        self.assertIsNone(auth_service.decode_token(unsigned))


class ServerFilesTests(unittest.TestCase):
    site = (SERVER / "nginx" / "site.inc.template").read_text(encoding="utf-8")

    def _blocks(self) -> dict[str, str]:
        return dict(re.findall(r"^location (.+?) \{(.*?)^\}", self.site, re.S | re.M))

    def test_no_header_line_inside_a_location(self):
        # One add_header or proxy_set_header there would drop all the security headers of the server.
        blocks = self._blocks()
        self.assertGreater(len(blocks), 6)
        for name, body in blocks.items():
            self.assertNotRegex(body, r"(?m)^\s*(add_header|proxy_set_header)\b", name)

    def test_only_public_answers_are_saved_for_everyone(self):
        saved = [re.search(r"\^/api/v1/\((.+)\)\$", name).group(1) for name, body in self._blocks().items() if "api_cache" in body]
        self.assertEqual(len(saved), 1)
        for word in ("auth", "admin", "scan", "predict", "region-analysis", "history", "chat", "reports"):
            self.assertNotIn(word, saved[0])
        for path in saved[0].replace("\\", "").split("|"):
            r = client.get(f"/api/v1/{path}")  # the address exists; 503 = no database or NASA key in the tests
            self.assertIn(r.status_code, (200, 503), path)
            self.assertNotIn("set-cookie", r.headers)

    def test_every_setting_of_the_compose_file_is_explained(self):
        compose = (SERVER / "docker-compose.yml").read_text(encoding="utf-8")
        example = (SERVER / ".env.server.example").read_text(encoding="utf-8")
        used = set(re.findall(r"(?<!\$)\$\{([A-Z_]+)", compose)) - {"NGINX_CONF_VERSION"}  # that one comes from deploy.sh
        self.assertEqual([k for k in sorted(used) if not re.search(rf"^{k}=", example, re.M)], [])


if __name__ == "__main__":
    unittest.main()
