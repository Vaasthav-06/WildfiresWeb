import logging
import bcrypt
import jwt
from datetime import datetime, timedelta, timezone
from backend import settings
from backend.services.database import execute, execute_returning, execute_strict, query_strict

logger = logging.getLogger(__name__)

JWT_SECRET = settings.JWT_SECRET
ACCESS_EXPIRE_MINUTES = 15
REFRESH_EXPIRE_DAYS = 7


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


# Checked when the e-mail address is unknown, so that the answer takes as long as for a known one (otherwise the
# time would tell a stranger which addresses have an account).
_NO_USER_HASH = hash_password("no such user")


def create_access_token(user_id: int, role: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "role": role,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def create_refresh_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=REFRESH_EXPIRE_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def decode_token(token: str, expected_type: str = "access") -> dict | None:
    """Payload of a valid token of the expected type ("access" or "refresh"), else None."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None
    if payload.get("type") != expected_type:
        return None
    return payload


def authenticate_user(email: str, password: str) -> dict | None:
    # Raises DatabaseUnavailable on an outage, so the caller can answer 503 instead of "wrong password".
    rows = query_strict(
        "SELECT id, email, role, full_name, password_hash, is_active, created_at, last_login FROM users WHERE email = %s",
        (email.lower().strip(),),
    )
    user = rows[0] if rows else None
    password_ok = verify_password(password, user["password_hash"] if user else _NO_USER_HASH)
    if user is None or not user["is_active"] or not password_ok:
        return None

    execute(
        "UPDATE users SET last_login = %s WHERE id = %s",
        (datetime.now(timezone.utc), user["id"]),
    )

    return {
        "id": user["id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user.get("full_name"),
        "is_active": user["is_active"],
        "created_at": user.get("created_at"),
        "last_login": user.get("last_login"),
    }


def create_user(email: str, password: str, full_name: str = None, role: str = "viewer") -> dict | None:
    return execute_returning(
        """INSERT INTO users (email, password_hash, full_name, role)
           VALUES (%s, %s, %s, %s) RETURNING id, email, role, full_name, is_active, created_at""",
        (email.lower().strip(), hash_password(password), full_name, role),
    )


def get_user_by_id(user_id: int) -> dict | None:
    rows = query_strict(
        "SELECT id, email, role, full_name, is_active, created_at, last_login FROM users WHERE id = %s",
        (user_id,),
    )
    return rows[0] if rows else None


def get_user_by_email(email: str) -> dict | None:
    rows = query_strict("SELECT id FROM users WHERE email = %s", (email.lower().strip(),))
    return rows[0] if rows else None


def list_users() -> list[dict]:
    return query_strict(
        "SELECT id, email, role, full_name, is_active, created_at, last_login FROM users ORDER BY id"
    )


def update_user(user_id: int, **kwargs) -> bool:
    allowed = {"role", "full_name", "is_active"}
    updates = {k: v for k, v in kwargs.items() if k in allowed}
    if not updates:
        return False

    set_clause = ", ".join(f"{k} = %s" for k in updates)
    values = list(updates.values()) + [user_id]
    rows = execute_strict(f"UPDATE users SET {set_clause} WHERE id = %s", tuple(values))
    return rows > 0
