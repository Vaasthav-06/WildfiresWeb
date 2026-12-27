import logging
import os
import threading
import time

import psycopg2
import psycopg2.errors
from psycopg2.extras import RealDictCursor

from backend import settings

logger = logging.getLogger(__name__)


class PoolTimeout(Exception):
    """Every connection stayed busy for DB_POOL_WAIT_SECONDS."""


class DatabaseDown(Exception):
    """The database could not be reached a moment ago; not tried again yet."""


class _Breaker:
    """After a failed connection the database is left alone for DB_RETRY_SECONDS and requests fail at once
    (503). Then one request tries again while the others keep failing fast. Without this, every request
    would wait for its own connection timeout and block the pages that need no database."""

    def __init__(self):
        self._lock = threading.Lock()
        self._down_until = 0.0
        self._trying = False

    def before_connect(self) -> None:
        with self._lock:
            if self._down_until == 0.0:
                return
            if self._trying or time.monotonic() < self._down_until:
                raise DatabaseDown("database unreachable")
            self._trying = True

    def result(self, ok: bool) -> None:
        with self._lock:
            self._trying = False
            self._down_until = 0.0 if ok else time.monotonic() + settings.DB_RETRY_SECONDS

    def is_down(self) -> bool:
        with self._lock:
            return self._down_until != 0.0 and (self._trying or time.monotonic() < self._down_until)


breaker = _Breaker()


class _Pool:
    """Thread-safe pool that waits for a free connection (instead of failing at once) and keeps up to
    `maxconn` connections open between requests, so busy moments do not reopen TLS connections."""

    # Idle connections older than this are closed instead of reused (hosted databases such as Neon drop
    # idle connections after a few minutes).
    MAX_IDLE_SECONDS = 120

    def __init__(self, dsn: str, maxconn: int):
        self._dsn = dsn
        self._slots = threading.BoundedSemaphore(max(1, maxconn))
        self._idle: list = []  # (connection, time it was returned)
        self._lock = threading.Lock()

    def _connect(self):
        breaker.before_connect()
        try:
            conn = psycopg2.connect(
                self._dsn, connect_timeout=settings.DB_CONNECT_TIMEOUT,
                # Notice a silently broken network within about 30 s instead of many minutes.
                keepalives=1, keepalives_idle=15, keepalives_interval=5, keepalives_count=3, tcp_user_timeout=30000)
        except Exception:
            breaker.result(False)
            raise
        breaker.result(True)
        return conn

    def getconn(self):
        if breaker.is_down():
            raise DatabaseDown("database unreachable")
        if not self._slots.acquire(timeout=settings.DB_POOL_WAIT_SECONDS):
            raise PoolTimeout("all database connections are busy")
        try:
            if breaker.is_down():  # it went down while this request was waiting
                raise DatabaseDown("database unreachable")
            conn, stale = None, []
            now = time.monotonic()
            with self._lock:
                while self._idle and conn is None:
                    c, since = self._idle.pop()
                    if c.closed or now - since > self.MAX_IDLE_SECONDS:
                        stale.append(c)
                    else:
                        conn = c
            for c in stale:
                self._close(c)
            return conn or self._connect()
        except Exception:
            self._slots.release()
            raise

    @staticmethod
    def _close(conn) -> None:
        try:
            conn.close()
        except Exception:
            pass

    def putconn(self, conn, close: bool = False) -> None:
        try:
            if close or conn.closed:
                self._close(conn)
            else:
                with self._lock:
                    self._idle.append((conn, time.monotonic()))
        finally:
            self._slots.release()

    def discard_idle(self) -> None:
        """Close every idle connection (after one turned out dead, the others usually are too)."""
        with self._lock:
            idle, self._idle = self._idle, []
        for c, _ in idle:
            self._close(c)


_pool: _Pool | None = None
_available = False
_pool_lock = threading.Lock()


def get_pool() -> _Pool | None:
    global _pool, _available
    if _pool is not None:
        return _pool

    url = os.environ.get("DATABASE_URL", "")
    if not url:
        logger.warning("DATABASE_URL not set — running without database")
        return None

    if breaker.is_down() or not _pool_lock.acquire(timeout=3):  # another request is already connecting
        return None
    try:
        if _pool is not None:
            return _pool
        try:
            pool = _Pool(url, settings.DB_POOL_MAX)
            pool.putconn(pool.getconn())  # fail now if the database cannot be reached
            _pool = pool
            _available = True
            init_schema()
            logger.info("Connected to PostgreSQL")
        except DatabaseDown:
            pass  # already logged when the connection failed
        except Exception as e:
            logger.error(f"Database connection failed: {type(e).__name__}: {e}")
            _available = False
            _pool = None
    finally:
        _pool_lock.release()

    return _pool


def close_pool() -> None:
    """Close the idle connections at shutdown."""
    if _pool is not None:
        _pool.discard_idle()


def is_available() -> bool:
    return _available and _pool is not None and not breaker.is_down()


def init_schema():
    pool = _pool
    if pool is None:
        return

    conn = pool.getconn()
    try:
        with conn.cursor() as cur:
            cur.execute("CREATE EXTENSION IF NOT EXISTS postgis;")

            cur.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id SERIAL PRIMARY KEY,
                    email VARCHAR(255) UNIQUE NOT NULL,
                    password_hash VARCHAR(255) NOT NULL,
                    role VARCHAR(50) NOT NULL DEFAULT 'viewer',
                    full_name VARCHAR(255),
                    is_active BOOLEAN NOT NULL DEFAULT true,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    last_login TIMESTAMPTZ
                );
            """)

            cur.execute("""
                CREATE TABLE IF NOT EXISTS zones (
                    id SERIAL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    type VARCHAR(50) NOT NULL,
                    state VARCHAR(100),
                    district VARCHAR(100),
                    area_ha REAL,
                    metadata JSONB DEFAULT '{}'::jsonb,
                    geom GEOMETRY(Geometry, 4326),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_zones_geom ON zones USING GIST(geom);")

            cur.execute("""
                CREATE TABLE IF NOT EXISTS zone_hierarchy (
                    id SERIAL PRIMARY KEY,
                    parent_zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
                    child_zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
                    UNIQUE(parent_zone_id, child_zone_id)
                );
            """)

            cur.execute("""
                CREATE TABLE IF NOT EXISTS alerts_history (
                    id SERIAL PRIMARY KEY,
                    zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
                    lat REAL NOT NULL,
                    lon REAL NOT NULL,
                    geom GEOMETRY(Point, 4326),
                    brightness REAL,
                    frp REAL,
                    confidence CHAR(1),
                    acquisition_date DATE,
                    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    dedup_key VARCHAR(64),
                    status VARCHAR(20) DEFAULT 'active'
                );
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_alerts_zone ON alerts_history(zone_id);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_alerts_date ON alerts_history(detected_at);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_alerts_geom ON alerts_history USING GIST(geom);")

            cur.execute("""
                CREATE TABLE IF NOT EXISTS vegetation_history (
                    id SERIAL PRIMARY KEY,
                    zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
                    year INTEGER NOT NULL,
                    month INTEGER NOT NULL,
                    ndvi REAL NOT NULL,
                    vegetation_cover_pct REAL DEFAULT 0,
                    disturbance_pct REAL DEFAULT 0,
                    notes TEXT,
                    UNIQUE(zone_id, year, month)
                );
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_veg_zone ON vegetation_history(zone_id);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_veg_year ON vegetation_history(year);")

            cur.execute("""
                CREATE TABLE IF NOT EXISTS points_of_interest (
                    id SERIAL PRIMARY KEY,
                    zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
                    name VARCHAR(255) NOT NULL,
                    type VARCHAR(50) NOT NULL,
                    lat REAL NOT NULL,
                    lon REAL NOT NULL,
                    geom GEOMETRY(Point, 4326),
                    metadata JSONB DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_poi_zone ON points_of_interest(zone_id);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_poi_geom ON points_of_interest USING GIST(geom);")

            cur.execute("""
                CREATE TABLE IF NOT EXISTS monitoring_scans (
                    id SERIAL PRIMARY KEY,
                    zone_id INTEGER REFERENCES zones(id) ON DELETE CASCADE,
                    before_year INTEGER NOT NULL,
                    after_year INTEGER NOT NULL,
                    before_ndvi REAL,
                    after_ndvi REAL,
                    ndvi_change REAL,
                    severity VARCHAR(20),
                    confidence REAL,
                    change_type VARCHAR(20),
                    affected_area_ha REAL DEFAULT 0,
                    data_source VARCHAR(100),
                    summary TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
            """)
            cur.execute("CREATE INDEX IF NOT EXISTS idx_scan_zone ON monitoring_scans(zone_id);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_scan_date ON monitoring_scans(created_at);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_scan_zone_date ON monitoring_scans(zone_id, created_at DESC);")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_zones_type ON zones(type);")

            conn.commit()
            logger.info("Database schema initialized")
    except Exception as e:
        conn.rollback()
        logger.error(f"Schema init failed: {e}")
    finally:
        pool.putconn(conn)


_RETRYABLE = (psycopg2.OperationalError, psycopg2.InterfaceError)


def _with_timeout(sql: str) -> str:
    # SET LOCAL lasts only for this transaction, so it also works through PgBouncer (Neon "-pooler").
    return f"SET LOCAL statement_timeout = {int(settings.DB_STATEMENT_TIMEOUT_MS)}; {sql}"


def _run(pool, sql: str, params, fetch: str):
    """Run one statement in its own transaction. fetch: 'all', 'one' or 'count'.
    If the server had dropped a pooled connection, retry on a fresh one."""
    for attempt in (1, 2, 3):
        conn = pool.getconn()
        try:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute(_with_timeout(sql), params)
                if fetch == "all":
                    out = [dict(r) for r in cur.fetchall()]
                elif fetch == "one":
                    row = cur.fetchone()
                    out = dict(row) if row else None
                else:
                    out = cur.rowcount
            conn.commit()
            pool.putconn(conn)
            return out
        except psycopg2.errors.QueryCanceled:  # our own time limit: the connection is fine, and asking again only costs more time
            conn.rollback()
            pool.putconn(conn)
            raise
        except _RETRYABLE:
            pool.putconn(conn, close=True)
            pool.discard_idle()
            if attempt == 3:
                raise
        except Exception:
            try:
                conn.rollback()
                pool.putconn(conn)
            except Exception:
                pool.putconn(conn, close=True)
            raise


def query(sql: str, params: tuple = None) -> list[dict]:
    """Run a SELECT and return rows as dicts; [] when the database is missing or the query fails.
    Prefer query_strict in request handlers, so an outage shows as 503 instead of empty data."""
    pool = get_pool()
    if pool is None:
        return []
    try:
        return _run(pool, sql, params, "all")
    except Exception as e:
        logger.error(f"Query failed: {e}")
        return []


class DatabaseUnavailable(Exception):
    """Raised by the *_strict helpers when the database is missing or a statement fails."""


def query_strict(sql: str, params: tuple = None) -> list[dict]:
    """Like query(), but raises DatabaseUnavailable instead of returning [] on failure."""
    pool = get_pool()
    if pool is None:
        raise DatabaseUnavailable("Database not configured or unreachable")
    try:
        return _run(pool, sql, params, "all")
    except Exception as e:
        logger.error(f"Query failed: {e}")
        raise DatabaseUnavailable(str(e)) from e


def execute(sql: str, params: tuple = None) -> int:
    """Run INSERT/UPDATE/DELETE and return the affected row count (0 on failure)."""
    pool = get_pool()
    if pool is None:
        return 0
    try:
        return _run(pool, sql, params, "count")
    except Exception as e:
        logger.error(f"Execute failed: {e}")
        return 0


def execute_strict(sql: str, params: tuple = None) -> int:
    """Like execute(), but raises DatabaseUnavailable on failure."""
    pool = get_pool()
    if pool is None:
        raise DatabaseUnavailable("Database not configured or unreachable")
    try:
        return _run(pool, sql, params, "count")
    except Exception as e:
        logger.error(f"Execute failed: {e}")
        raise DatabaseUnavailable(str(e)) from e


def execute_returning(sql: str, params: tuple = None) -> dict | None:
    """Run INSERT ... RETURNING and return the new row (None on failure)."""
    pool = get_pool()
    if pool is None:
        return None
    try:
        return _run(pool, sql, params, "one")
    except Exception as e:
        logger.error(f"Execute returning failed: {e}")
        return None


def ping() -> bool:
    """True when a trivial query succeeds (used by /ready)."""
    pool = get_pool()
    if pool is None:
        return False
    try:
        return _run(pool, "SELECT 1 AS ok", None, "all")[0]["ok"] == 1
    except Exception:
        return False
