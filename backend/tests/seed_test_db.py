"""TEST ONLY: fills a throwaway local PostGIS database with the reserve outlines and made-up TEST numbers.

    set TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/wildfire_test
    venv\\Scripts\\python.exe -B backend/tests/seed_test_db.py

It refuses any database that is not on this computer or whose name does not end in "_test".
Test login: admin@test.local / test-password-123
"""
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
URL = os.environ.get("TEST_DATABASE_URL", "")
u = urlparse(URL)
if u.hostname not in ("127.0.0.1", "localhost", "db") or not u.path.endswith("_test"):
    raise SystemExit("TEST_DATABASE_URL must be a local database whose name ends in _test")
os.environ["DATABASE_URL"] = URL
os.environ.setdefault("JWT_SECRET", "x" * 40)
sys.path.insert(0, str(ROOT))

from backend.services import auth_service, database as db  # noqa: E402
from backend.services.satellite_provider import DATA_SOURCE  # noqa: E402

if db.get_pool() is None:
    raise SystemExit("The test database cannot be reached")
db.execute_strict("TRUNCATE users, zones, zone_hierarchy, vegetation_history, points_of_interest, monitoring_scans, alerts_history RESTART IDENTITY CASCADE")
regions = json.loads((ROOT / "data" / "regions.json").read_text(encoding="utf-8"))
for rid in ("corbett", "similipal", "jyotikuchi", "laisong"):
    r = regions[rid]
    geom = json.loads((ROOT / "frontend/public/gis/boundaries" / f"{rid}_boundary.geojson").read_text(encoding="utf-8"))["features"][0]["geometry"]
    row = db.execute_returning(
        """INSERT INTO zones (name, type, state, area_ha, metadata, geom)
           VALUES (%s, 'reserve', %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)) RETURNING id""",
        (r["name"], r["state"], r["area_sq_km"] * 100,
         json.dumps({"real_source": r["source"], "official_boundary": r["official_boundary"]}), json.dumps(geom)))
    for i, year in enumerate(range(2019, 2026)):
        db.execute_strict(
            "INSERT INTO vegetation_history (zone_id, year, month, ndvi, vegetation_cover_pct, notes) VALUES (%s,%s,0,%s,%s,%s)",
            (row["id"], year, 0.60 + 0.01 * (row["id"] - 2) * i, 80 + i, DATA_SOURCE))
    db.execute_strict(
        """INSERT INTO monitoring_scans (zone_id, before_year, after_year, before_ndvi, after_ndvi, ndvi_change, severity,
           change_type, affected_area_ha, data_source, summary) VALUES (%s,2019,2025,0.7,0.64,-0.06,'moderate','declining',10,%s,'TEST')""",
        (row["id"], DATA_SOURCE))
auth_service.create_user("admin@test.local", "test-password-123", "Test Admin", "admin")
auth_service.create_user("viewer@test.local", "test-password-123", "Test Viewer", "viewer")
print("test database ready:", db.query("SELECT (SELECT count(*) FROM zones) z, (SELECT count(*) FROM users) u")[0])
