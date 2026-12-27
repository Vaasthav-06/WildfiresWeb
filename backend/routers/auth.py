from fastapi import APIRouter, Depends, HTTPException, Request, status

from backend import settings
from backend.middleware.auth_middleware import get_current_user, require_admin
from backend.middleware.rate_limit import client_ip, hit, seconds_blocked, too_many
from backend.schemas.auth_schemas import LoginRequest, RefreshRequest, TokenResponse, UserCreate, UserOut, UserUpdate
from backend.services.auth_service import (
    authenticate_user, create_access_token, create_refresh_token,
    decode_token, create_user, list_users, update_user, get_user_by_id, get_user_by_email,
)
from backend.services.database import DatabaseUnavailable

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

_DB_DOWN = HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")


def _user_out(u: dict) -> UserOut:
    return UserOut(
        id=u["id"], email=u["email"], role=u["role"],
        full_name=u.get("full_name"), is_active=u["is_active"],
        created_at=u.get("created_at"), last_login=u.get("last_login"),
    )


@router.post("/login")
def login(req: LoginRequest, request: Request):
    wait = hit("login", client_ip(request), settings.RATE_LOGIN_PER_15MIN, 900)
    if wait:
        raise too_many(wait, "login attempts")
    email = req.email.lower().strip()
    locked = seconds_blocked("login-fail", email, settings.LOGIN_MAX_FAILURES, settings.LOGIN_LOCK_SECONDS)
    if locked:
        raise too_many(locked, "failed logins for this account")

    try:
        user = authenticate_user(email, req.password)
    except DatabaseUnavailable:
        raise _DB_DOWN
    if user is None:
        hit("login-fail", email, 10_000, settings.LOGIN_LOCK_SECONDS)  # remember the failure
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    return TokenResponse(
        access_token=create_access_token(user["id"], user["role"]),
        refresh_token=create_refresh_token(user["id"]),
        user=_user_out(user),
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh(req: RefreshRequest, request: Request):
    wait = hit("refresh", client_ip(request), 60, 900)
    if wait:
        raise too_many(wait)
    payload = decode_token(req.refresh_token, "refresh")
    if payload is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    try:
        user_id = int(payload.get("sub", 0))
        user = get_user_by_id(user_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    except DatabaseUnavailable:
        raise _DB_DOWN
    if user is None or not user["is_active"]:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    return TokenResponse(
        access_token=create_access_token(user_id, user["role"]),
        refresh_token=create_refresh_token(user_id),
        user=_user_out(user),
    )


@router.get("/me", response_model=UserOut)
def me(user: dict = Depends(get_current_user)):
    return _user_out(user)


@router.post("/users", response_model=UserOut)
def add_user(req: UserCreate, _: dict = Depends(require_admin)):
    try:
        if get_user_by_email(req.email) is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already exists")
    except DatabaseUnavailable:
        raise _DB_DOWN

    user = create_user(req.email, req.password, req.full_name, req.role)
    if user is None:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to create user")
    return _user_out(user)


@router.get("/users", response_model=list[UserOut])
def get_users(_: dict = Depends(require_admin)):
    try:
        return [_user_out(u) for u in list_users()]
    except DatabaseUnavailable:
        raise _DB_DOWN


@router.put("/users/{user_id}", response_model=UserOut)
def edit_user(user_id: int, body: UserUpdate, _: dict = Depends(require_admin)):
    try:
        ok = update_user(user_id, **body.model_dump(exclude_none=True))
    except DatabaseUnavailable:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    try:
        u = get_user_by_id(user_id)
    except DatabaseUnavailable:
        raise _DB_DOWN
    if u is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return _user_out(u)
