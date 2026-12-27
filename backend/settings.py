"""Runtime settings read from environment variables.

Every default keeps the behaviour of the current hosting (Render backend, Vercel frontend, Neon
database). The institute server turns features on or off through `deploy/server/.env.server.example`.
"""
import logging
import os
import secrets

logger = logging.getLogger(__name__)


def _flag(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "").strip() or default)
    except ValueError:
        logger.warning("%s is not a whole number; using %s", name, default)
        return default


APP_ENV = os.environ.get("APP_ENV", "").strip().lower()
IS_PRODUCTION = APP_ENV == "production"

# API documentation pages (/docs, /redoc, /openapi.json): on unless APP_ENV=production.
ENABLE_API_DOCS = _flag("ENABLE_API_DOCS", not IS_PRODUCTION)

# Background workers (heatmap, FIRMS, geo-fence alerts, encroachment warm-up). Keep one backend process.
RUN_BACKGROUND_WORKERS = _flag("RUN_BACKGROUND_WORKERS", True)

# Analyse the satellite images of every reserve at start-up (only does something where data/imagery exists).
# The Land Cover Change page uses ready-made files, so the server can turn this off to save memory and CPU.
ENCROACHMENT_WARMUP = _flag("ENCROACHMENT_WARMUP", True)

# Chatbot retrieval model (sentence-transformers + FAISS). Off by default: it needs several hundred MB of RAM.
RAG_ENABLED = _flag("RAG_ENABLED", False)

# Client address for rate limits. Behind a proxy (Render, Nginx) the last X-Forwarded-For entry is the
# address that proxy saw; a visitor cannot forge it. Turn off only when the backend is reached directly.
TRUST_X_FORWARDED_FOR = _flag("TRUST_X_FORWARDED_FOR", True)

# Rate limits (requests per window per visitor). Generous defaults: normal use never reaches them.
RATE_LIMIT_ENABLED = _flag("RATE_LIMIT_ENABLED", True)
RATE_LOGIN_PER_15MIN = _int("RATE_LOGIN_PER_15MIN", 20)
LOGIN_MAX_FAILURES = _int("LOGIN_MAX_FAILURES", 5)          # per e-mail address, then locked
LOGIN_LOCK_SECONDS = _int("LOGIN_LOCK_SECONDS", 900)
RATE_SATELLITE_PER_HOUR = _int("RATE_SATELLITE_PER_HOUR", 20)  # new scans / area measurements
RATE_SAT_IMAGE_PER_HOUR = _int("RATE_SAT_IMAGE_PER_HOUR", 120)
# Per visitor and day, so that one visitor cannot use up SAT_DAILY_BUDGET, which everyone shares.
RATE_AREA_PER_DAY = _int("RATE_AREA_PER_DAY", 10)        # drawn areas; each one needs a measurement for every year
RATE_SCAN_PER_DAY = _int("RATE_SCAN_PER_DAY", 20)        # NDVI Change comparisons
RATE_SAT_IMAGE_PER_DAY = _int("RATE_SAT_IMAGE_PER_DAY", 60)
RATE_CHAT_PER_MIN = _int("RATE_CHAT_PER_MIN", 20)
RATE_REPORTS_PER_MIN = _int("RATE_REPORTS_PER_MIN", 10)
RATE_PREDICT_PER_MIN = _int("RATE_PREDICT_PER_MIN", 120)

# Copernicus Sentinel Hub calls the whole server may make per day (results served from the disk cache do
# not count). The free tier is about 10,000 requests a month; 300 a day stays under it.
SAT_DAILY_BUDGET = _int("SAT_DAILY_BUDGET", 300)
# Copernicus counts processing units (free: 10,000 a month), estimated in satellite_provider._units. 0 = no limit.
SAT_DAILY_UNITS = _int("SAT_DAILY_UNITS", 600)
SAT_MONTHLY_UNITS = _int("SAT_MONTHLY_UNITS", 9000)
SAT_MAX_CONCURRENT_SCANS = _int("SAT_MAX_CONCURRENT_SCANS", 2)

# Database pool.
DB_POOL_MAX = _int("DB_POOL_MAX", 10)
DB_POOL_WAIT_SECONDS = _int("DB_POOL_WAIT_SECONDS", 15)
DB_CONNECT_TIMEOUT = _int("DB_CONNECT_TIMEOUT", 10)
DB_RETRY_SECONDS = _int("DB_RETRY_SECONDS", 10)              # after a failed connection, wait this long before the next try
DB_STATEMENT_TIMEOUT_MS = _int("DB_STATEMENT_TIMEOUT_MS", 30000)

LOG_FORMAT = os.environ.get("LOG_FORMAT", "plain").strip().lower()
SLOW_REQUEST_MS = _int("SLOW_REQUEST_MS", 5000)  # slower requests are written to the log


def _jwt_secret() -> str:
    value = os.environ.get("JWT_SECRET", "").strip()
    if value.startswith("#"):  # a comment from a settings file, read as the value: publicly known, so not a secret
        value = ""
    if len(value) >= 32:
        return value
    if IS_PRODUCTION:
        raise RuntimeError("JWT_SECRET must be set to at least 32 characters when APP_ENV=production")
    if value:
        logger.warning("JWT_SECRET is shorter than 32 characters; set a longer one")
        return value
    # No secret configured: a random one per process. Tokens stop working after a restart, but nobody
    # can forge them (the old fixed default string was public).
    logger.warning("JWT_SECRET is not set; using a random secret (users must log in again after a restart)")
    return secrets.token_urlsafe(48)


JWT_SECRET = _jwt_secret()
