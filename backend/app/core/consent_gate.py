"""ConsentGate: the single backend check for consent-dependent features.

Used by every feature that processes a student's data with AI or records video (M2, M5),
and by onboarding (platform use). It is pure logic over a consent snapshot that the caller
loads fresh from the database on every request — nothing is cached, so a revocation takes
effect on the very next request. Unknown scopes are denied (fail closed).

Rules:
- Minors: the guardian consent must be `granted` (not revoked/declined/expired) AND include
  the requested scope.
- Adults: `platform` is covered by accepting the terms; `ai_processing` requires the user's own
  current consent; `recordings` has no separate documented adult consent (allowed).
- The legal sufficiency of the guardian verification method is a separate pre-launch gate
  (`legal.guardian_consent_method_approved`), enforced at deployment, not here.
"""

from dataclasses import dataclass, field
from enum import StrEnum

from app.core.errors import AppError


class ConsentScope(StrEnum):
    PLATFORM = "platform"
    AI_PROCESSING = "ai_processing"
    RECORDINGS = "recordings"


class GuardianConsentStatus(StrEnum):
    REQUESTED = "requested"
    GRANTED = "granted"
    DECLINED = "declined"
    EXPIRED = "expired"
    REVOKED = "revoked"


class ConsentRequiredError(AppError):
    status_code, code, title = 409, "guardian_consent_required", "Consent required"


@dataclass(frozen=True, slots=True)
class ConsentSnapshot:
    is_minor: bool
    guardian_status: GuardianConsentStatus | None = None
    guardian_scopes: frozenset[str] = field(default_factory=frozenset)
    # The user's own current consents (latest row per type), e.g. {"terms", "ai_processing"}.
    own_consents: frozenset[str] = field(default_factory=frozenset)


def is_allowed(snapshot: ConsentSnapshot, scope: str) -> bool:
    try:
        requested = ConsentScope(scope)
    except ValueError:
        return False  # unknown scope: fail closed

    if snapshot.is_minor:
        return (
            snapshot.guardian_status is GuardianConsentStatus.GRANTED
            and requested.value in snapshot.guardian_scopes
        )

    if requested is ConsentScope.PLATFORM:
        return "terms" in snapshot.own_consents
    if requested is ConsentScope.AI_PROCESSING:
        return "ai_processing" in snapshot.own_consents
    return True  # recordings: no separate adult consent is documented


def require(snapshot: ConsentSnapshot, scope: str) -> None:
    if not is_allowed(snapshot, scope):
        if snapshot.is_minor:
            detail = "This feature needs your parent or guardian's consent."
        else:
            detail = "This feature needs your consent. You can update it in Settings."
        raise ConsentRequiredError(detail)
