"""Password hashing, password policy, one-time tokens and JWT access tokens.

- Passwords: Argon2id (argon2-cffi). Verification never raises for bad input; it returns False.
- One-time / refresh tokens: 32 random bytes; only their SHA-256 is ever stored.
- Access tokens: HS256 JWT with a `kid` header so keys can be rotated without logging users out.
"""

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.config import Settings

# --- Passwords ----------------------------------------------------------------------------

PASSWORD_MIN_LENGTH = 10
PASSWORD_MAX_LENGTH = 128

_hasher = PasswordHasher(time_cost=3, memory_cost=64 * 1024, parallelism=4)
# Used to spend comparable time when the account does not exist (enumeration resistance).
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """True if the password matches. With no hash (unknown user), still burns equivalent time."""
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def password_policy_violations(password: str, email: str | None = None) -> list[str]:
    """Return human-readable policy violations (empty list = acceptable)."""
    problems: list[str] = []
    if len(password) < PASSWORD_MIN_LENGTH:
        problems.append(f"Password must be at least {PASSWORD_MIN_LENGTH} characters.")
    if len(password) > PASSWORD_MAX_LENGTH:
        problems.append(f"Password must be at most {PASSWORD_MAX_LENGTH} characters.")
    if email:
        local_part = email.split("@", 1)[0].lower()
        if len(local_part) >= 3 and local_part in password.lower():
            problems.append("Password must not contain your email address.")
    return problems


# --- Opaque tokens ------------------------------------------------------------------------


def generate_token() -> str:
    """URL-safe random token with 256 bits of entropy (sent to the user, never stored)."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """SHA-256 hex digest used for storage and lookup of opaque tokens."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


# --- JWT access tokens --------------------------------------------------------------------

JWT_ALGORITHM = "HS256"
_REQUIRED_CLAIMS = ["sub", "role", "sid", "ver", "iat", "exp", "jti"]


class TokenError(Exception):
    """Access token is missing, malformed, signed with an unknown key, or invalid."""


class TokenExpiredError(TokenError):
    """Access token was valid but has expired (client should refresh)."""


@dataclass(frozen=True, slots=True)
class AccessClaims:
    user_id: uuid.UUID
    role: str
    session_id: uuid.UUID
    token_version: int
    expires_at: datetime


def create_access_token(
    settings: Settings,
    *,
    user_id: uuid.UUID,
    role: str,
    session_id: uuid.UUID,
    token_version: int,
    now: datetime | None = None,
) -> tuple[str, datetime]:
    if not settings.jwt_signing_keys:
        raise RuntimeError("No JWT signing keys configured")
    issued = now or datetime.now(UTC)
    expires = issued + timedelta(seconds=settings.access_token_ttl_seconds)
    payload = {
        "sub": str(user_id),
        "role": role,
        "sid": str(session_id),
        "ver": token_version,
        "iat": int(issued.timestamp()),
        "exp": int(expires.timestamp()),
        "jti": uuid.uuid4().hex,
    }
    key = settings.jwt_signing_keys[settings.jwt_active_kid].get_secret_value()
    token = jwt.encode(
        payload, key, algorithm=JWT_ALGORITHM, headers={"kid": settings.jwt_active_kid}
    )
    return token, expires


def decode_access_token(settings: Settings, token: str) -> AccessClaims:
    try:
        kid = jwt.get_unverified_header(token).get("kid")
    except jwt.PyJWTError as exc:
        raise TokenError("malformed token") from exc
    secret = settings.jwt_signing_keys.get(kid) if isinstance(kid, str) else None
    if secret is None:
        raise TokenError("unknown signing key")
    try:
        payload = jwt.decode(
            token,
            secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],  # never trust the token's own alg header
            options={"require": _REQUIRED_CLAIMS},
        )
        return AccessClaims(
            user_id=uuid.UUID(payload["sub"]),
            role=str(payload["role"]),
            session_id=uuid.UUID(payload["sid"]),
            token_version=int(payload["ver"]),
            expires_at=datetime.fromtimestamp(payload["exp"], UTC),
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpiredError("token expired") from exc
    except (jwt.PyJWTError, ValueError, KeyError, TypeError) as exc:
        raise TokenError("invalid token") from exc
