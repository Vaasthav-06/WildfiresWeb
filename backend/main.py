import sys
import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))

_file = os.path.abspath(__file__)
_backend_dir = os.path.dirname(_file)
_project_root = os.path.dirname(_backend_dir)
_parent = os.path.dirname(_project_root)

for p in [_project_root, _parent]:
    if p not in sys.path:
        sys.path.insert(0, p)

import json
import logging
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from backend import settings


class _JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {"time": datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
               "level": record.levelname, "logger": record.name, "message": record.getMessage()}
        out.update(getattr(record, "fields", {}))
        if record.exc_info:
            out["exception"] = self.formatException(record.exc_info)
        return json.dumps(out, ensure_ascii=False)


logging.basicConfig(level=logging.INFO)
if settings.LOG_FORMAT == "json":
    for _h in logging.getLogger().handlers:
        _h.setFormatter(_JsonFormatter())
    for _name in ("uvicorn", "uvicorn.error"):
        logging.getLogger(_name).handlers.clear()
        logging.getLogger(_name).propagate = True
    logging.getLogger("uvicorn.access").disabled = True  # replaced by the "request" lines below
logger = logging.getLogger(__name__)
access_logger = logging.getLogger("wildfire.request")

_STARTED_AT = time.time()


def _start_thread(name: str, target) -> None:
    def run():
        try:
            target()
        except Exception as e:  # failures are fine here: every feature has its own "unavailable" state
            logger.info(f"{name} skipped: {e}")
    threading.Thread(target=run, name=name, daemon=True).start()


@asynccontextmanager
async def lifespan(app: FastAPI):
    from backend.services.database import get_pool

    get_pool()

    def _warm():  # load model/land polygon off the request path
        from wildfire_engine.inference.predictor import predictor, _is_on_land
        _is_on_land(20.0, 78.0)
        predictor._ensure_loaded()

    _start_thread("Model warm-up", _warm)

    if settings.RAG_ENABLED:
        from backend.rag.retriever import preload
        _start_thread("Chatbot preload", preload)

    if settings.RUN_BACKGROUND_WORKERS:
        from backend.routers.heatmap import start_heatmap_worker
        from backend.services.firms import start_firms_worker

        def _warm_encroachment():  # first-time analysis of each reserve, so the page opens fast
            from backend.services.encroachment import warm_cache
            warm_cache()

        if settings.ENCROACHMENT_WARMUP:
            _start_thread("Encroachment warm-up", _warm_encroachment)
        start_heatmap_worker()
        if os.environ.get("FIRMS_API_KEY"):
            start_firms_worker()

            def _warm_geofence():  # fences + first NASA FIRMS download, so the GIS page opens fast
                from backend.services.geofence_live import live_fires
                live_fires(2)

            _start_thread("Geo-fence warm-up", _warm_geofence)
    else:
        logger.info("Background workers are off (RUN_BACKGROUND_WORKERS=0)")

    yield
    from backend.services.database import close_pool
    close_pool()


app = FastAPI(
    title="Wildfires India API", version="1.0.0", lifespan=lifespan,
    docs_url="/docs" if settings.ENABLE_API_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_API_DOCS else None,
    openapi_url="/openapi.json" if settings.ENABLE_API_DOCS else None,
)

ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=4)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in ALLOWED_ORIGINS if o.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "If-None-Match"],
    expose_headers=["Retry-After", "ETag"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    ms = round((time.perf_counter() - started) * 1000)
    # Path only, never the query string or headers. Health checks are left out.
    if settings.LOG_FORMAT == "json" and request.url.path not in ("/health", "/ready"):
        access_logger.info("request", extra={"fields": {
            "method": request.method, "path": request.url.path, "status": response.status_code, "ms": ms}})
    elif ms >= settings.SLOW_REQUEST_MS:
        access_logger.warning("slow request: %s %s %s in %s ms", request.method, request.url.path, response.status_code, ms)
    h = response.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("X-Frame-Options", "DENY")
    h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if settings.IS_PRODUCTION:
        h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


from backend.routers.heatmap import router as heatmap_router
from backend.routers.predict import router as predict_router
from backend.routers.tile_route import router as tile_router
from backend.routers.firms_route import router as firms_router
from backend.routers.search import router as search_router
from backend.routers.model_info import router as model_router
from backend.routers.region_analysis import router as region_router
from backend.routers.alerts import router as alerts_router
from backend.routers.auth import router as auth_router
from backend.routers.admin import router as admin_router
from backend.routers.deforestation import router as deforestation_router
from backend.routers.gis import router as gis_router
from backend.routers.geofence import router as geofence_router
from backend.routers.monitoring import router as monitoring_router
from backend.routers.reports import router as reports_router
from backend.routers.encroachment import router as encroachment_router
from backend.routers.chat import router as chat_router

app.include_router(heatmap_router)
app.include_router(predict_router)
app.include_router(tile_router)
app.include_router(firms_router)
app.include_router(search_router)
app.include_router(model_router)
app.include_router(region_router)
app.include_router(alerts_router)
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(deforestation_router)
app.include_router(gis_router)
app.include_router(geofence_router)
app.include_router(monitoring_router)
app.include_router(reports_router)
app.include_router(encroachment_router)
app.include_router(chat_router)


@app.get("/health")
def health():
    """Liveness: the process is up. Use /ready for the state of its parts."""
    return {"status": "ok", "service": "wildfires-india-api"}


def _age_seconds(iso: str) -> int | None:
    try:
        return int(time.time() - datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())
    except (ValueError, AttributeError):
        return None


@app.get("/ready")
def ready():
    """Readiness: database, model, heatmap, FIRMS and chatbot state (no secrets). 503 when a configured
    database cannot be reached; the other parts each have their own "unavailable" message on the site."""
    from backend.routers.heatmap import current_points
    from backend.services import database, geofence_live
    from backend.services.satellite_provider import budget
    from wildfire_engine.inference.predictor import predictor

    db_configured = bool(os.environ.get("DATABASE_URL"))
    db_ok = database.ping() if db_configured else None
    points, generated_at, missing = current_points()
    firms = geofence_live._cache.get("data")
    checks = {
        "database": {"configured": db_configured, "ok": db_ok},
        "model": {"loaded": predictor._bundle is not None or predictor._legacy_model is not None},
        "heatmap": {"points": len(points), "generated_at": generated_at or None,
                    "age_seconds": _age_seconds(generated_at) if generated_at else None,
                    "missing_points": missing},
        "firms": {"configured": bool(os.environ.get("FIRMS_API_KEY")),
                  "fetched_at": firms["fetched_at"] if firms else None,
                  "age_seconds": _age_seconds(firms["fetched_at"]) if firms else None},
        "satellite": budget.status(),
        "chatbot": {"enabled": settings.RAG_ENABLED},
        "uptime_seconds": int(time.time() - _STARTED_AT),
    }
    if settings.RAG_ENABLED:
        from backend.rag.retriever import is_ready
        checks["chatbot"]["ready"] = is_ready()
    ok = db_ok is not False
    return JSONResponse({"status": "ready" if ok else "degraded", "checks": checks}, status_code=200 if ok else 503)
