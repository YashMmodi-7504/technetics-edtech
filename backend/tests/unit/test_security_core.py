"""Step 2: security core — passwords, tokens, JWT, age eligibility, ConsentGate."""

import uuid
from datetime import UTC, date, datetime, timedelta

import jwt
import pytest
from pydantic import SecretStr, ValidationError

from app.core import consent_gate as cg
from app.core.config import Environment, Settings
from app.core.eligibility import (
    AgeCategory,
    age_on,
    classify_age,
    majority_date,
    today_in_india,
)
from app.core.security import (
    TokenError,
    TokenExpiredError,
    create_access_token,
    decode_access_token,
    generate_token,
    hash_password,
    hash_token,
    password_needs_rehash,
    password_policy_violations,
    verify_password,
)

KEY_A = "a" * 40
KEY_B = "b" * 40


def _settings(**kw: object) -> Settings:
    base: dict[str, object] = {
        "environment": Environment.TEST,
        "jwt_signing_keys": {"k1": KEY_A},
        "jwt_active_kid": "k1",
    }
    base.update(kw)
    return Settings(_env_file=None, **base)  # type: ignore[arg-type]


# --- passwords ----------------------------------------------------------------------------


def test_hash_and_verify_roundtrip() -> None:
    h = hash_password("correct horse battery")
    assert h.startswith("$argon2id$")
    assert verify_password(h, "correct horse battery")
    assert not verify_password(h, "wrong password!!")
    assert not password_needs_rehash(h)


def test_verify_handles_missing_and_garbage_hashes() -> None:
    assert verify_password(None, "anything-at-all") is False
    assert verify_password("not-a-hash", "anything-at-all") is False


def test_hashes_are_salted() -> None:
    assert hash_password("same password 1") != hash_password("same password 1")


@pytest.mark.parametrize(
    ("password", "email", "ok"),
    [
        ("short", None, False),
        ("x" * 10, None, True),
        ("x" * 129, None, False),
        ("priya.sharma2024!", "priya.sharma@example.com", False),
        ("Tr0ub4dor&3xyz", "priya.sharma@example.com", True),
        ("ab-is-in-here-123", "ab@example.com", True),  # local part < 3 chars ignored
    ],
)
def test_password_policy(password: str, email: str | None, ok: bool) -> None:
    assert (password_policy_violations(password, email) == []) is ok


# --- opaque tokens ------------------------------------------------------------------------


def test_tokens_are_random_and_hash_is_stable() -> None:
    t1, t2 = generate_token(), generate_token()
    assert t1 != t2 and len(t1) >= 43
    assert hash_token(t1) == hash_token(t1)
    assert len(hash_token(t1)) == 64
    assert hash_token(t1) != t1


# --- JWT ----------------------------------------------------------------------------------


def _claims() -> dict[str, object]:
    return {
        "user_id": uuid.uuid4(),
        "role": "student",
        "session_id": uuid.uuid4(),
        "token_version": 3,
    }


def test_jwt_roundtrip_and_kid_header() -> None:
    s = _settings()
    c = _claims()
    token, exp = create_access_token(s, **c)  # type: ignore[arg-type]
    assert jwt.get_unverified_header(token)["kid"] == "k1"
    decoded = decode_access_token(s, token)
    assert decoded.user_id == c["user_id"]
    assert decoded.role == "student"
    assert decoded.session_id == c["session_id"]
    assert decoded.token_version == 3
    assert abs((exp - datetime.now(UTC)).total_seconds() - 900) < 5


def test_jwt_expired() -> None:
    s = _settings()
    past = datetime.now(UTC) - timedelta(hours=1)
    token, _ = create_access_token(s, now=past, **_claims())  # type: ignore[arg-type]
    with pytest.raises(TokenExpiredError):
        decode_access_token(s, token)


def test_jwt_tampered_payload_rejected() -> None:
    s = _settings()
    token, _ = create_access_token(s, **_claims())  # type: ignore[arg-type]
    header, _payload, sig = token.split(".")
    forged = jwt.encode({"sub": str(uuid.uuid4()), "role": "super_admin"}, "x" * 40, "HS256")
    with pytest.raises(TokenError):
        decode_access_token(s, f"{header}.{forged.split('.')[1]}.{sig}")


def test_jwt_alg_none_rejected() -> None:
    s = _settings()
    payload = {
        "sub": str(uuid.uuid4()),
        "role": "super_admin",
        "sid": str(uuid.uuid4()),
        "ver": 0,
        "iat": 0,
        "exp": 9999999999,
        "jti": "x",
    }
    unsigned = jwt.encode(payload, None, algorithm="none", headers={"kid": "k1"})
    with pytest.raises(TokenError):
        decode_access_token(s, unsigned)


def test_jwt_unknown_kid_rejected() -> None:
    other = _settings(jwt_signing_keys={"k9": KEY_B}, jwt_active_kid="k9")
    token, _ = create_access_token(other, **_claims())  # type: ignore[arg-type]
    with pytest.raises(TokenError):
        decode_access_token(_settings(), token)


def test_jwt_key_rotation_keeps_old_tokens_valid() -> None:
    old = _settings()
    token, _ = create_access_token(old, **_claims())  # type: ignore[arg-type]
    rotated = _settings(jwt_signing_keys={"k1": KEY_A, "k2": KEY_B}, jwt_active_kid="k2")
    assert decode_access_token(rotated, token).role == "student"
    new_token, _ = create_access_token(rotated, **_claims())  # type: ignore[arg-type]
    assert jwt.get_unverified_header(new_token)["kid"] == "k2"


@pytest.mark.parametrize("garbage", ["", "abc", "a.b.c", "Bearer xyz"])
def test_jwt_garbage_rejected(garbage: str) -> None:
    with pytest.raises(TokenError):
        decode_access_token(_settings(), garbage)


def test_settings_reject_short_keys_and_bad_active_kid() -> None:
    with pytest.raises(ValidationError):
        _settings(jwt_signing_keys={"k1": "short"})
    with pytest.raises(ValidationError):
        _settings(jwt_active_kid="missing")


def test_settings_require_keys_in_production() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment=Environment.PRODUCTION)


def test_secret_keys_not_in_repr() -> None:
    s = _settings()
    assert KEY_A not in repr(s)
    assert isinstance(s.jwt_signing_keys["k1"], SecretStr)


# --- age eligibility ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("dob", "on", "expected"),
    [
        (date(2008, 6, 15), date(2024, 6, 14), 15),
        (date(2008, 6, 15), date(2024, 6, 15), 16),
        (date(2008, 2, 29), date(2026, 2, 28), 17),  # leap-day: birthday counted on 1 Mar
        (date(2008, 2, 29), date(2026, 3, 1), 18),
        (date(2008, 2, 29), date(2028, 2, 29), 20),
    ],
)
def test_age_on(dob: date, on: date, expected: int) -> None:
    assert age_on(dob, on) == expected


def test_future_dob_rejected() -> None:
    with pytest.raises(ValueError):
        age_on(date(2030, 1, 1), date(2026, 1, 1))


@pytest.mark.parametrize(
    ("dob", "expected"),
    [
        (date(2010, 11, 22), AgeCategory.INELIGIBLE),  # 15y364d
        (date(2010, 11, 21), AgeCategory.MINOR),  # exactly 16
        (date(2008, 11, 22), AgeCategory.MINOR),  # 17y364d
        (date(2008, 11, 21), AgeCategory.ADULT),  # exactly 18
        (date(1990, 1, 1), AgeCategory.ADULT),
    ],
)
def test_classify_age_boundaries_min_16(dob: date, expected: AgeCategory) -> None:
    assert classify_age(dob, date(2026, 11, 21), minimum_age=16) is expected


def test_minimum_age_bounds_enforced() -> None:
    with pytest.raises(ValueError):
        classify_age(date(2000, 1, 1), date(2026, 1, 1), minimum_age=15)
    with pytest.raises(ValueError):
        classify_age(date(2000, 1, 1), date(2026, 1, 1), minimum_age=22)


def test_raised_minimum_age() -> None:
    assert classify_age(date(2009, 1, 1), date(2026, 11, 21), 18) is AgeCategory.INELIGIBLE


def test_today_in_india_crosses_date_line_correctly() -> None:
    # 20:00 UTC on 20 Nov is already 21 Nov in India (UTC+5:30).
    assert today_in_india(datetime(2026, 11, 20, 20, 0, tzinfo=UTC)) == date(2026, 11, 21)


def test_majority_date() -> None:
    assert majority_date(date(2008, 2, 29)) == date(2026, 3, 1)
    assert majority_date(date(2009, 7, 4)) == date(2027, 7, 4)


# --- ConsentGate --------------------------------------------------------------------------

ALL_SCOPES = frozenset({"platform", "ai_processing", "recordings"})


def _minor(status: cg.GuardianConsentStatus | None, scopes: frozenset[str]) -> cg.ConsentSnapshot:
    return cg.ConsentSnapshot(is_minor=True, guardian_status=status, guardian_scopes=scopes)


@pytest.mark.parametrize(
    "status",
    [
        None,
        cg.GuardianConsentStatus.REQUESTED,
        cg.GuardianConsentStatus.DECLINED,
        cg.GuardianConsentStatus.EXPIRED,
        cg.GuardianConsentStatus.REVOKED,
    ],
)
@pytest.mark.parametrize("scope", sorted(ALL_SCOPES))
def test_minor_without_granted_consent_is_denied_everything(
    status: cg.GuardianConsentStatus | None, scope: str
) -> None:
    snap = _minor(status, ALL_SCOPES)
    assert not cg.is_allowed(snap, scope)
    with pytest.raises(cg.ConsentRequiredError) as exc:
        cg.require(snap, scope)
    assert exc.value.code == "guardian_consent_required"


def test_minor_granted_respects_scopes() -> None:
    snap = _minor(cg.GuardianConsentStatus.GRANTED, frozenset({"platform"}))
    assert cg.is_allowed(snap, "platform")
    assert not cg.is_allowed(snap, "ai_processing")
    assert not cg.is_allowed(snap, "recordings")


def test_revocation_takes_effect_on_next_check() -> None:
    granted = _minor(cg.GuardianConsentStatus.GRANTED, ALL_SCOPES)
    assert cg.is_allowed(granted, "recordings")
    revoked = _minor(cg.GuardianConsentStatus.REVOKED, ALL_SCOPES)
    assert not cg.is_allowed(revoked, "recordings")


def test_adult_rules() -> None:
    adult = cg.ConsentSnapshot(is_minor=False, own_consents=frozenset({"terms", "privacy"}))
    assert cg.is_allowed(adult, "platform")
    assert not cg.is_allowed(adult, "ai_processing")  # own AI consent not given
    assert cg.is_allowed(adult, "recordings")
    with_ai = cg.ConsentSnapshot(is_minor=False, own_consents=frozenset({"terms", "ai_processing"}))
    assert cg.is_allowed(with_ai, "ai_processing")


@pytest.mark.parametrize("is_minor", [True, False])
def test_unknown_scope_fails_closed(is_minor: bool) -> None:
    snap = cg.ConsentSnapshot(
        is_minor=is_minor,
        guardian_status=cg.GuardianConsentStatus.GRANTED,
        guardian_scopes=ALL_SCOPES | {"everything"},
        own_consents=frozenset({"terms", "ai_processing", "everything"}),
    )
    assert not cg.is_allowed(snap, "everything")
    assert not cg.is_allowed(snap, "")
