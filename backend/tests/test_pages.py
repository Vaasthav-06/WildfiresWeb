"""Small rules behind the pages that visitors would notice at once if they broke.

Run from WILDFIRE_WEB:  venv\\Scripts\\python.exe -m unittest discover -s backend/tests -t .
"""
import re
import unittest
from datetime import date
from unittest import mock

from fastapi.testclient import TestClient

from backend.main import app
from backend.middleware import rate_limit
from backend.services import geofence_live as gl
from backend.services import report_service as rs
from backend.services.satellite_provider import _same_season

client = TestClient(app)


class CheckAPointTests(unittest.TestCase):
    def setUp(self):
        rate_limit.reset()

    def test_abroad_is_not_called_water(self):
        for lat, lon in ((31.5, 74.3), (23.8, 90.4), (28.2, 84.0), (11.7, 92.7)):  # Lahore, Dhaka, Pokhara, Port Blair
            body = client.get(f"/api/v1/predict?lat={lat}&lon={lon}").json()
            self.assertTrue(body.get("outside_area"), (lat, lon, body))
            self.assertNotIn("water_body", body)


    def test_reservoir_is_water_and_its_shore_is_not(self):
        from backend.services.water_mask import is_on_water
        self.assertTrue(is_on_water(29.5621, 78.7507))  # open water of the Ramganga reservoir in Corbett
        body = client.get("/api/v1/predict?lat=29.5621&lon=78.7507").json()
        self.assertTrue(body.get("water_body"), body)
        facts = __import__("json").loads((gl.ROOT / "data/regions.json").read_text(encoding="utf-8"))
        for rid, r in facts.items():
            self.assertFalse(is_on_water(*r["score_point"]), rid)


class ForestLossTests(unittest.TestCase):
    """The published land cover results: forest loss may only hold land that was forest before."""

    def test_totals(self):
        import json
        files = [f for f in (gl.ROOT / "frontend/public/landcover").glob("*/2*.json")]
        self.assertEqual(len(files), 24)
        for f in files:
            d = json.loads(f.read_text(encoding="utf-8"))
            s, classes = d["summary"], [c for c in d["classes"] if c["is_loss"]]
            self.assertAlmostEqual(s["loss_inside_ha"], sum(c["forest_inside_ha"] for c in classes), delta=0.5, msg=f.name)
            self.assertAlmostEqual(s["loss_inside_ha"] + s["other_loss_inside_ha"],
                                   sum(c["pixel_area_inside_ha"] for c in classes), delta=0.5, msg=f.name)
            loss = [p["properties"] for p in d["features"]["features"] if p["properties"]["is_loss"]]
            self.assertTrue(all(p["was_forest"] == (p["lc_before"] == "Forest") for p in loss))
            self.assertEqual(s["loss_patches_inside"], sum(p["was_forest"] and p["zone"] == "inside" for p in loss))

    def test_one_year_dip_has_a_warning(self):
        from backend.services.encroachment import _one_year_dip
        seen = {2018: 0.771, 2019: 0.703, 2020: 0.784, 2023: 0.78}
        self.assertIn("2019", _one_year_dip(seen, (2018, 2019)))
        self.assertIn("2019", _one_year_dip(seen, (2019, 2023)))
        self.assertIsNone(_one_year_dip(seen, (2018, 2020)))
        self.assertIsNone(_one_year_dip({2019: 0.7, 2023: 0.6}, (2019, 2023)))  # nothing to compare with


class DrawnAreaTests(unittest.TestCase):
    def test_only_india(self):
        from backend.routers.deforestation import MIN_SHARE_IN_INDIA, _share_in_india

        def ok(lat, lon):
            return _share_in_india(lat - .1, lon - .1, lat + .1, lon + .1) >= MIN_SHARE_IN_INDIA
        for name, at in {"Corbett": (29.55, 78.85), "Port Blair": (11.7, 92.7), "Kochi": (10.0, 76.35)}.items():
            self.assertTrue(ok(*at), name)
        for name, at in {"Kathmandu": (27.7, 85.3), "Lahore": (31.5, 74.3), "sea": (18.0, 69.0), "Colombo": (7.2, 79.9)}.items():
            self.assertFalse(ok(*at), name)


class SameSeasonTests(unittest.TestCase):
    def test_days_count_not_only_months(self):
        autumn = (date(2019, 10, 1), date(2019, 12, 31))
        self.assertTrue(_same_season(autumn, (date(2025, 10, 1), date(2025, 12, 27))))
        self.assertTrue(_same_season((date(2019, 12, 1), date(2020, 1, 31)), (date(2023, 12, 5), date(2024, 2, 5))))
        self.assertFalse(_same_season(autumn, (date(2025, 2, 1), date(2025, 4, 30))))
        # Same start and end months, but almost a year against one month.
        self.assertFalse(_same_season((date(2019, 10, 20), date(2020, 10, 10)), (date(2022, 10, 1), date(2022, 10, 31))))


class ReserveAreaTests(unittest.TestCase):
    def test_every_page_shows_the_same_area(self):
        import json
        facts = json.loads((gl.ROOT / "data/regions.json").read_text(encoding="utf-8"))
        for r in gl.fences()["regions"]:
            smallest = min(z["area_km2"] for z in r["zones"])  # the park itself; the tiger reserve is larger
            self.assertAlmostEqual(smallest, facts[r["id"]]["area_sq_km"], delta=0.11, msg=r["id"])


class PdfTests(unittest.TestCase):
    SERIES = {f"Reserve {i}": [{"year": y, "ndvi": 0.6, "cover": 80.0} for y in range(2019, 2026)] for i in range(4)}

    def _make(self, lang):
        with mock.patch.object(rs, "_vegetation_series", lambda z: self.SERIES):
            return bytes(rs.generate_deforestation_pdf(lang=lang))

    def test_four_reserves_fit_on_one_page(self):
        for lang in ("en", "hi"):
            self.assertEqual(len(re.findall(rb"/Type /Page\b", self._make(lang))), 1, lang)

    def test_hindi_letters_are_joined(self):
        import uharfbuzz  # noqa: F401  (without it, vowel signs land in the wrong place)
        seen = []
        real = rs.FPDF.set_text_shaping
        with mock.patch.object(rs.FPDF, "set_text_shaping", lambda s, *a, **k: (seen.append(1), real(s, *a, **k))[1]):
            self._make("hi")
            self.assertEqual(len(seen), 1)
            self._make("en")
            self.assertEqual(len(seen), 1)


if __name__ == "__main__":
    unittest.main()
