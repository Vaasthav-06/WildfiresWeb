"""Build the fire risk heatmap from Open-Meteo weather and write it to a JSON file.

Run by .github/workflows/heatmap.yml, so the web server does not have to ask Open-Meteo for the
whole grid itself. An incomplete heatmap is not written: the previous file stays published.

Usage: python scripts/data/build_heatmap_snapshot.py heatmap.json
"""
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from wildfire_engine.inference.predictor import predictor  # noqa: E402


def main(out: str) -> None:
    points = predictor.predict_heatmap(resolution=0.5)
    missing = predictor.last_heatmap_missing_points
    if missing or not points:
        raise SystemExit(f"Not published: {missing} places had no weather data ({len(points)} scored)")
    saved = {"points": points, "generated_at": datetime.now(timezone.utc).isoformat(),
             "epoch": time.time(), "missing": 0, "weather_time": f"{predictor.last_heatmap_weather_time:%Y-%m-%dT%H:%MZ}"}
    Path(out).write_text(json.dumps(saved))
    print(f"Wrote {out}: {len(points)} places")


if __name__ == "__main__":
    main(sys.argv[1])
