"""Fill vegetation_history with measured Sentinel-2 values (one row per zone per year).

Run from WILDFIRE_WEB:  python -m backend.services.seed_vegetation
Needs DATABASE_URL and the Sentinel Hub keys in .env. Years without usable images are skipped.
"""
import logging
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

from backend.services.database import execute, query
from backend.services.satellite_provider import DATA_SOURCE, SatelliteServiceError, get_provider
from backend.services.vegetation_trend import SERIES_FIRST_YEAR as FIRST_YEAR

logger = logging.getLogger(__name__)


def seed() -> int:
    provider = get_provider()
    zones = query("""SELECT id, name, ST_AsGeoJSON(geom) as geojson FROM zones
                     WHERE type = 'reserve' AND metadata->>'real_source' IS NOT NULL""")
    last_year = datetime.now().year - 1  # only complete seasons
    count = 0
    for zone in zones:
        for year in range(FIRST_YEAR, last_year + 1):
            try:
                stats = provider.fetch_season_stats(zone["geojson"], year)
            except SatelliteServiceError as e:
                logger.warning("%s %s skipped: %s", zone["name"], year, e)
                continue
            if stats is None:
                logger.warning("No Sentinel-2 data for %s %s", zone["name"], year)
                continue
            ndvi, cover = stats
            execute(
                """INSERT INTO vegetation_history (zone_id, year, month, ndvi, vegetation_cover_pct, disturbance_pct, notes)
                   VALUES (%s, %s, 0, %s, %s, NULL, %s) ON CONFLICT (zone_id, year, month) DO NOTHING""",
                (zone["id"], year, round(ndvi, 4), round(cover, 1), DATA_SOURCE),
            )
            count += 1
            logger.info("%s %s: NDVI %.3f, vegetated %.1f%%", zone["name"], year, ndvi, cover)
    return count


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print("rows fetched:", seed())
