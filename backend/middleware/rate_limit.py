"""Small in-memory rate limiter (one backend process, no extra packages).

Use as a route dependency: `Depends(rate_limit("chat", 20, 60))`. Over the limit the visitor gets
HTTP 429 with a Retry-After header. Counts are kept per bucket and client address.
"""
import threading
import time
from collections import deque

from fastapi import HTTPException, Request

from backend import settings

_hits: dict[tuple[str, str], deque] = {}
_lock = threading.Lock()
_MAX_KEYS = 50_000
_last_prune = 0.0


def client_ip(request: Request) -> str:
    if settings.TRUST_X_FORWARDED_FOR:
        fwd = request.headers.get("x-forwarded-for", "")
        if fwd:
            return fwd.split(",")[-1].strip() or "unknown"
    return request.client.host if request.client else "unknown"


def _prune(now: float) -> None:
    global _last_prune
    if now - _last_prune < 60 and len(_hits) < _MAX_KEYS:
        return
    _last_prune = now
    for key in [k for k, q in _hits.items() if not q or now - q[-1] > 86400]:
        del _hits[key]
    while len(_hits) >= _MAX_KEYS:
        _hits.pop(next(iter(_hits)))


def hit(bucket: str, key: str, limit: int, window_s: int) -> int:
    """Record one request; return 0 when allowed, else seconds until the next one is allowed."""
    if not settings.RATE_LIMIT_ENABLED or limit <= 0:
        return 0
    now = time.monotonic()
    with _lock:
        _prune(now)
        q = _hits.setdefault((bucket, key), deque())
        while q and now - q[0] >= window_s:
            q.popleft()
        if len(q) >= limit:
            return max(1, int(window_s - (now - q[0])) + 1)
        q.append(now)
        return 0


def seconds_blocked(bucket: str, key: str, max_hits: int, window_s: int) -> int:
    """Without recording anything: seconds until fewer than `max_hits` hits remain in the window."""
    if not settings.RATE_LIMIT_ENABLED or max_hits <= 0:
        return 0
    now = time.monotonic()
    with _lock:
        q = _hits.get((bucket, key))
        if not q:
            return 0
        while q and now - q[0] >= window_s:
            q.popleft()
        if len(q) < max_hits:
            return 0
        return max(1, int(window_s - (now - q[len(q) - max_hits])) + 1)


def _wait_text(seconds: int) -> str:
    if seconds < 120:
        return f"{seconds} seconds"
    return f"{round(seconds / 60)} minutes" if seconds < 7200 else f"{round(seconds / 3600)} hours"


def too_many(retry_after: int, what: str = "requests") -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=f"Too many {what}. Please try again in {_wait_text(retry_after)}.",
        headers={"Retry-After": str(retry_after)},
    )


def rate_limit(bucket: str, limit: int, window_s: int, what: str = "requests"):
    def dependency(request: Request) -> None:
        wait = hit(bucket, client_ip(request), limit, window_s)
        if wait:
            raise too_many(wait, what)
    return dependency


def reset() -> None:
    """Forget every count (used by tests)."""
    with _lock:
        _hits.clear()
