"""Small load test for a LOCAL backend (refuses any other address).

    venv\\Scripts\\python.exe scripts/dev/load_test.py --base http://127.0.0.1:8000 --users 5 10 25 --seconds 8

Each user sends one request after another, with a short pause, over a mix of page endpoints.
Prints requests/s, errors, p50 and p95 per number of users, and the backend's memory and CPU when --pid is given.
"""
import argparse
import json
import random
import statistics
import threading
import time
from urllib.parse import urlparse

import requests

requests.packages.urllib3.disable_warnings()

PATHS = ["/api/v1/heatmap", "/api/v1/alerts?limit=20", "/api/v1/alerts/summary", "/api/v1/firms",
         "/api/v1/geofence/fences", "/api/v1/geofence/fires?days=2", "/api/v1/model-info",
         "/api/v1/predict?lat={lat}&lon={lon}", "/api/v1/region-analysis/corbett", "/health"]
DB_PATHS = ["/api/v1/gis/map-data", "/api/v1/deforestation/zones", "/api/v1/monitoring/history?limit=20"]


def pct(values: list[float], p: float) -> float:
    return sorted(values)[min(len(values) - 1, int(len(values) * p))] if values else float("nan")


def run(base: str, paths: list[str], users: int, seconds: float, pause: float) -> dict:
    times: dict[str, list[float]] = {p: [] for p in paths}
    errors: list[str] = []
    stop = time.monotonic() + seconds

    def user(n: int) -> None:
        rnd, s = random.Random(n), requests.Session()
        s.verify = False  # local test certificate
        while time.monotonic() < stop:
            p = rnd.choice(paths)
            url = base + p.format(lat=round(rnd.uniform(20, 25), 2), lon=round(rnd.uniform(76, 82), 2))
            t = time.perf_counter()
            try:
                r = s.get(url, timeout=60)
                r.content
                if r.status_code >= 400:
                    errors.append(f"{p} {r.status_code}")
            except requests.RequestException as e:
                errors.append(f"{p} {type(e).__name__}")
            times[p].append((time.perf_counter() - t) * 1000)
            time.sleep(pause)

    started = time.monotonic()
    threads = [threading.Thread(target=user, args=(i,)) for i in range(users)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    took = time.monotonic() - started
    every = [v for vs in times.values() for v in vs]
    return {"users": users, "requests": len(every), "rps": round(len(every) / took, 1), "errors": len(errors),
            "p50_ms": round(statistics.median(every), 1), "p95_ms": round(pct(every, 0.95), 1), "max_ms": round(max(every), 1),
            "error_examples": sorted(set(errors))[:5],
            "p95_by_path": {p: round(pct(v, 0.95), 1) for p, v in times.items() if v}}


def process(pid: int | None) -> dict:
    try:
        import psutil
        p = psutil.Process(pid)
        return {"memory_mb": round(p.memory_info().rss / 2**20), "cpu_seconds": round(sum(p.cpu_times()[:2]), 1),
                "threads": p.num_threads()}
    except Exception:
        return {}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    ap.add_argument("--users", type=int, nargs="+", default=[5, 10, 25])
    ap.add_argument("--seconds", type=float, default=8)
    ap.add_argument("--pause", type=float, default=0.05)
    ap.add_argument("--database", action="store_true", help="also ask the endpoints that need a database")
    ap.add_argument("--pid", type=int)
    a = ap.parse_args()
    if urlparse(a.base).hostname not in ("127.0.0.1", "localhost"):
        raise SystemExit("Only a local server may be load-tested.")
    for n in a.users:
        print(json.dumps(run(a.base, PATHS + (DB_PATHS if a.database else []), n, a.seconds, a.pause) | process(a.pid)))
