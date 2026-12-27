import json
import threading

from fastapi import APIRouter, Response

from backend.services.firms import get_firms

router = APIRouter(prefix="/api/v1", tags=["firms"])

# About 1,000 detections make ~1 MB of JSON; encode it once per list (get_firms reuses the same list
# object for up to a minute) instead of on every request.
_body: dict = {"key": None, "bytes": b""}
_lock = threading.Lock()


@router.get("/firms")
def firms():
    data, updated = get_firms()
    key = (id(data), updated, len(data))
    with _lock:
        if _body["key"] != key:
            # available=false: NASA could not be reached. The empty list then does not mean "no fires".
            _body["bytes"] = json.dumps({"detections": data, "updated": updated, "count": len(data),
                                         "available": bool(updated)},
                                        separators=(",", ":")).encode()
            _body["key"] = key
        body = _body["bytes"]
    return Response(body, media_type="application/json")
