"""PostgreSQL enum types used by the Milestone 1 tables (doc 03, checklist §2)."""

from enum import StrEnum

from sqlalchemy import Enum


class UserRole(StrEnum):
    SUPER_ADMIN = "super_admin"
    ADMIN = "admin"
    MENTOR = "mentor"
    STUDENT = "student"


class UserStatus(StrEnum):
    PENDING_VERIFICATION = "pending_verification"
    PENDING_GUARDIAN_CONSENT = "pending_guardian_consent"
    ACTIVE = "active"
    INVITED = "invited"
    SUSPENDED = "suspended"
    DEACTIVATED = "deactivated"


class AccountOrigin(StrEnum):
    SELF_REGISTRATION = "self_registration"
    ADMIN_CREATED = "admin_created"
    INVITATION = "invitation"


class AuthTokenPurpose(StrEnum):
    EMAIL_VERIFICATION = "email_verification"
    # A token-purpose label, not a credential (false positive for secret scanners).
    PASSWORD_RESET = "password_reset"  # noqa: S105  # nosec B105
    INVITATION = "invitation"


class CohortStatus(StrEnum):
    ACTIVE = "active"
    ARCHIVED = "archived"


class SectorPreference(StrEnum):
    PRIVATE = "private"
    GOVERNMENT = "government"
    BOTH = "both"


class EnrolmentStatus(StrEnum):
    APPLIED = "applied"
    ADMITTED = "admitted"
    ON_HOLD = "on_hold"
    REJECTED = "rejected"
    COMPLETED = "completed"
    WITHDRAWN = "withdrawn"


class GuardianConsentStatus(StrEnum):
    REQUESTED = "requested"
    GRANTED = "granted"
    DECLINED = "declined"
    EXPIRED = "expired"
    REVOKED = "revoked"


class DeadlinePolicy(StrEnum):
    SOFT = "soft"
    HARD = "hard"


class PhaseStatus(StrEnum):
    LOCKED = "locked"
    IN_PROGRESS = "in_progress"
    PENDING_REVIEW = "pending_review"
    CHANGES_REQUESTED = "changes_requested"
    COMPLETED = "completed"


class CompletionMode(StrEnum):
    APPROVED = "approved"
    ADMIN_OVERRIDE = "admin_override"
    AUTOMATED_VALIDATION = "automated_validation"  # added by migration 0008


class PhaseReviewAction(StrEnum):
    INITIALIZED = "initialized"
    UNLOCKED = "unlocked"
    SUBMITTED = "submitted"
    APPROVED = "approved"
    CHANGES_REQUESTED = "changes_requested"
    OVERRIDE_COMPLETED = "override_completed"
    REOPENED = "reopened"
    AUTO_APPROVED = "auto_approved"  # added by migration 0008


class EmailStatus(StrEnum):
    QUEUED = "queued"
    SENT = "sent"
    FAILED = "failed"
    BOUNCED = "bounced"


class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    DEAD = "dead"
    CANCELLED = "cancelled"


# (python enum, postgres type name) — the single source for migrations and models.
PG_ENUMS: tuple[tuple[type[StrEnum], str], ...] = (
    (UserRole, "user_role"),
    (UserStatus, "user_status"),
    (AccountOrigin, "account_origin"),
    (AuthTokenPurpose, "auth_token_purpose"),
    (CohortStatus, "cohort_status"),
    (SectorPreference, "sector_preference"),
    (EnrolmentStatus, "enrolment_status"),
    (GuardianConsentStatus, "guardian_consent_status"),
    (DeadlinePolicy, "deadline_policy"),
    (PhaseStatus, "phase_status"),
    (CompletionMode, "completion_mode"),
    (PhaseReviewAction, "phase_review_action"),
    (EmailStatus, "email_status"),
    (JobStatus, "job_status"),
)


def pg_enum(py_enum: type[StrEnum]) -> Enum:
    """Column type for a native PG enum. Types are created by migration 0001, not by tables."""
    name = dict(PG_ENUMS)[py_enum]
    return Enum(
        py_enum,
        name=name,
        values_callable=lambda e: [m.value for m in e],
        create_type=False,
        validate_strings=True,
    )
