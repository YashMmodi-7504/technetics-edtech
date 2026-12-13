"""Request/response models for authentication and account endpoints (contract doc 16 §2)."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.core.security import PASSWORD_MAX_LENGTH


class Strict(BaseModel):
    # No global whitespace stripping: passwords must be taken verbatim.
    model_config = ConfigDict(extra="forbid")


# Student sign-up / sign-in address: only its shape is checked here. Full email validation runs in
# the route (app/api/v1/auth.py: _email_ok) unless the local-only DEV_RELAXED_AUTH switch is on.
AuthEmail = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$"
    ),
]


class ConsentsIn(Strict):
    terms: bool
    privacy: bool
    ai_processing: bool = False


class GuardianIn(Strict):
    name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    relationship: str = Field(min_length=2, max_length=40)


class RegisterIn(Strict):
    email: AuthEmail
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    full_name: str = Field(min_length=2, max_length=150)
    mobile: str | None = Field(default=None, pattern=r"^\+?[1-9][0-9]{7,14}$")
    date_of_birth: date
    guardian: GuardianIn | None = None
    consents: ConsentsIn


class TokenIn(Strict):
    token: str = Field(min_length=20, max_length=200)


class EmailIn(Strict):
    email: AuthEmail


class LoginIn(Strict):
    email: AuthEmail
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class ResetPasswordIn(Strict):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class ChangePasswordIn(Strict):
    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)


class AcceptInvitationIn(Strict):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    date_of_birth: date | None = None
    guardian: GuardianIn | None = None
    consents: ConsentsIn


class ScopesIn(Strict):
    platform: bool
    ai_processing: bool
    recordings: bool


class DeclarationsIn(Strict):
    is_parent_or_guardian: bool
    is_adult: bool


class GuardianDecisionIn(Strict):
    decision: Literal["grant", "decline", "revoke"]
    guardian_name: str | None = Field(default=None, min_length=2, max_length=150)
    relationship: str | None = Field(default=None, min_length=2, max_length=40)
    declarations: DeclarationsIn | None = None
    scopes: ScopesIn | None = None


class UserRefOut(BaseModel):
    id: uuid.UUID
    full_name: str
    role: str


class StudentMeOut(BaseModel):
    is_minor: bool
    guardian_consent_status: str | None
    onboarding_completed: bool
    admission_status: str | None
    # "automatic": completing the profile opens Phase 1; "manual": an admin decides.
    admission_mode: Literal["automatic", "manual"]
    current_phase: int | None
    mentor: UserRefOut | None


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: str
    status: str
    student: StudentMeOut | None = None


class MessageOut(BaseModel):
    message: str


class StatusOut(BaseModel):
    status: str


class SessionOut(BaseModel):
    id: uuid.UUID
    user_agent: str | None
    created_at: datetime
    current: bool
