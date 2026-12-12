"""Phase 1 — Core Skills: the student's own research journey (documentation/
phase-1-implementation-plan.md §5).

Integrity rules enforced here:
- The platform never researches for the student: it shows instructions and the fixed master
  prompts. The student's roles, listings and top skills/tools are read only from their own
  consolidated PDF, and only after it passes validation; nothing is entered by hand or invented.
- Extracted data is saved in the same transaction that approves the submission: a rejected or
  failed upload writes nothing else, and an approved one cannot be replaced.
- Approval of the consolidated PDF is decided only by the deterministic server-side validator
  (app/engines/pdf_validation.py). No endpoint accepts a status from the client, and the
  phase status can only change inside PhaseService (DB trigger guard).
- Students only ever see their own admitted enrolment; staff routes are scoped (mentors →
  assigned students, admins → all).
"""

import asyncio
import hashlib
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    Principal,
    client_ip,
    get_session,
    get_settings_dep,
    require_csrf,
    require_roles,
)
from app.api.v1.mentor_staff import ensure_student_in_scope
from app.core.config import Settings
from app.core.errors import AppError, ConflictError, NotFoundError, ValidationFailedError
from app.engines.pdf_validation import (
    VALIDATOR_VERSION,
    ValidationConfig,
    normalise,
    validate_pdf,
)
from app.models import (
    Enrolment,
    Institution,
    Phase1PdfSubmission,
    Phase1RoleFinding,
    Phase1RoleListing,
    Phase1StepProgress,
    Phase1StudentRole,
    StudentPhaseProgress,
    StudentProfile,
    User,
)
from app.models.enums import CompletionMode, EnrolmentStatus, PhaseStatus, UserRole
from app.models.enums_p1 import SkillKind
from app.models.phase1_core import FINDINGS_PER_KIND, ROLE_LIMIT, PdfSubmissionStatus
from app.services import audit, notifications, phases, settings_store, storage
from app.services.consent import require_scope
from app.services.phase1_content import (
    MASTER_PROMPT_2,
    SELF_STEP_KEYS,
    STEPS,
    fill_prompt_1,
)

student_only = require_roles(UserRole.STUDENT)
staff = require_roles(UserRole.MENTOR, UserRole.ADMIN, UserRole.SUPER_ADMIN)
student_router = APIRouter(
    prefix="/student/phase-1",
    tags=["phase1-core"],
    dependencies=[Depends(student_only), Depends(require_csrf)],
)
staff_router = APIRouter(
    prefix="/staff/students",
    tags=["phase1-core"],
    dependencies=[Depends(staff), Depends(require_csrf)],
)

MAX_UPLOADS_PER_HOUR = 10
STALE_VALIDATION = timedelta(minutes=15)


class NotAdmittedError(AppError):
    status_code, code, title = 409, "not_admitted", "Not admitted"


class TooManyAttemptsError(AppError):
    status_code, code, title = 429, "too_many_attempts", "Too many attempts"


class FileRejectedError(AppError):
    status_code, code, title = 422, "file_rejected", "File rejected"


# --- loaders --------------------------------------------------------------------------------


async def _enrolment_and_phase(
    session: AsyncSession, student_id: uuid.UUID, *, lock: bool = False
) -> tuple[Enrolment, StudentPhaseProgress]:
    enrolment = (
        await session.execute(
            select(Enrolment).where(
                Enrolment.student_id == student_id,
                Enrolment.status.in_((EnrolmentStatus.ADMITTED, EnrolmentStatus.COMPLETED)),
            )
        )
    ).scalar_one_or_none()
    if enrolment is None:
        raise NotAdmittedError("Phase 1 opens after your admission is confirmed.")
    query = select(StudentPhaseProgress).where(
        StudentPhaseProgress.enrolment_id == enrolment.id,
        StudentPhaseProgress.phase_number == 1,
    )
    if lock:
        query = query.with_for_update()
    p1 = (await session.execute(query)).scalar_one()
    return enrolment, p1


def _editable(p1: StudentPhaseProgress) -> bool:
    return p1.status in (PhaseStatus.IN_PROGRESS, PhaseStatus.CHANGES_REQUESTED)


def _require_editable(p1: StudentPhaseProgress) -> None:
    if not _editable(p1):
        msg = (
            "Phase 1 is complete; your research can no longer be changed."
            if p1.status is PhaseStatus.COMPLETED
            else "Phase 1 is not open for changes."
        )
        raise ConflictError(msg, code="phase_locked")


async def _writable(
    session: AsyncSession, principal: Principal, *, lock: bool = False
) -> tuple[Enrolment, StudentPhaseProgress]:
    profile = await session.get(StudentProfile, principal.id)
    if profile is None:
        raise NotFoundError("Student profile not found.")
    await require_scope(session, profile, "platform")
    enrolment, p1 = await _enrolment_and_phase(session, principal.id, lock=lock)
    _require_editable(p1)
    return enrolment, p1


async def _roles(session: AsyncSession, enrolment_id: uuid.UUID) -> list[Phase1StudentRole]:
    return list(
        (
            await session.execute(
                select(Phase1StudentRole)
                .where(Phase1StudentRole.enrolment_id == enrolment_id)
                .order_by(Phase1StudentRole.sequence)
            )
        ).scalars()
    )


async def _findings(
    session: AsyncSession, role_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[Phase1RoleFinding]]:
    out: dict[uuid.UUID, list[Phase1RoleFinding]] = {rid: [] for rid in role_ids}
    if not role_ids:
        return out
    rows = (
        await session.execute(
            select(Phase1RoleFinding)
            .where(Phase1RoleFinding.student_role_id.in_(role_ids))
            .order_by(Phase1RoleFinding.kind, Phase1RoleFinding.rank)
        )
    ).scalars()
    for f in rows:
        out[f.student_role_id].append(f)
    return out


async def _listings(session: AsyncSession, role_id: uuid.UUID) -> list[Phase1RoleListing]:
    return list(
        (
            await session.execute(
                select(Phase1RoleListing)
                .where(Phase1RoleListing.student_role_id == role_id)
                .order_by(Phase1RoleListing.listing_no)
            )
        ).scalars()
    )


async def _listing_counts(session: AsyncSession, role_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    counts: dict[uuid.UUID, int] = dict.fromkeys(role_ids, 0)
    if role_ids:
        rows = await session.execute(
            select(Phase1RoleListing.student_role_id, func.count())
            .where(Phase1RoleListing.student_role_id.in_(role_ids))
            .group_by(Phase1RoleListing.student_role_id)
        )
        counts.update(dict(rows.all()))
    return counts


async def _approved_submission(
    session: AsyncSession, enrolment_id: uuid.UUID
) -> Phase1PdfSubmission | None:
    return (
        await session.execute(
            select(Phase1PdfSubmission).where(
                Phase1PdfSubmission.enrolment_id == enrolment_id,
                Phase1PdfSubmission.status == PdfSubmissionStatus.APPROVED,
            )
        )
    ).scalar_one_or_none()


async def _own_role(
    session: AsyncSession, enrolment_id: uuid.UUID, role_id: uuid.UUID
) -> Phase1StudentRole:
    role = await session.get(Phase1StudentRole, role_id)
    if role is None or role.enrolment_id != enrolment_id:
        raise NotFoundError("Role not found.")
    return role


async def _config(session: AsyncSession) -> dict[str, int]:
    return {
        "pdf_max_mb": int(await settings_store.get_value(session, "phase1.pdf_max_mb", 20)),
        "pdf_max_pages": int(await settings_store.get_value(session, "phase1.pdf_max_pages", 500)),
        "min_records_per_role": int(
            await settings_store.get_value(session, "phase1.min_records_per_role", 1)
        ),
        "min_description_chars": int(
            await settings_store.get_value(session, "phase1.min_description_chars", 30)
        ),
        "min_core_skills": int(
            await settings_store.get_value(session, "phase1.min_core_skills", 1)
        ),
    }


# --- serialisers ----------------------------------------------------------------------------


def _finding_out(f: Phase1RoleFinding) -> dict[str, Any]:
    return {"id": f.id, "rank": f.rank, "name": f.name, "is_core": f.is_core}


def _role_out(
    role: Phase1StudentRole, findings: list[Phase1RoleFinding], listings_count: int = 0
) -> dict[str, Any]:
    skills = [_finding_out(f) for f in findings if f.kind is SkillKind.SKILL]
    tools = [_finding_out(f) for f in findings if f.kind is SkillKind.TOOL]
    return {
        "id": role.id,
        "sequence": role.sequence,
        "title": role.title,
        "eligibility": role.eligibility,
        "notes": role.notes,
        "research_completed": role.research_completed_at is not None,
        "research_completed_at": role.research_completed_at,
        "is_preferred": role.is_preferred,
        "skills": skills,
        "tools": tools,
        "findings_complete": len(skills) == FINDINGS_PER_KIND and len(tools) == FINDINGS_PER_KIND,
        "listings_count": listings_count,
    }


def _listing_out(x: Phase1RoleListing) -> dict[str, Any]:
    return {
        "id": x.id,
        "listing_no": x.listing_no,
        "company_name": x.company_name,
        "job_title": x.job_title,
        "job_description": x.job_description,
        "key_skills": x.key_skills,
        "page_number": x.page_number,
    }


def _submission_out(s: Phase1PdfSubmission, *, full: bool = False) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": s.id,
        "attempt_no": s.attempt_no,
        "status": s.status.value,
        "original_name": s.original_name,
        "size_bytes": s.size_bytes,
        "page_count": s.page_count,
        "submitted_at": s.submitted_at,
        "validated_at": s.validated_at,
        "validator_version": s.validator_version,
        "error_count": len(s.errors or []),
        "warning_count": len(s.warnings or []),
    }
    if full:
        out["errors"] = s.errors or []
        out["warnings"] = s.warnings or []
        out["report"] = s.validation_report
    return out


async def _profile_details(session: AsyncSession, student_id: uuid.UUID) -> dict[str, Any]:
    user = await session.get(User, student_id)
    profile = await session.get(StudentProfile, student_id)
    college: str | None = None
    if profile is not None and profile.institution_id is not None:
        inst = await session.get(Institution, profile.institution_id)
        college = inst.name if inst else None
    if college is None and profile is not None:
        college = profile.institution_name_other
    branch = (profile.specialization or profile.qualification) if profile else None
    sector = profile.preferred_sector.value if profile and profile.preferred_sector else None
    name = user.full_name if user else None
    prompt, missing = fill_prompt_1(name, branch, college, sector)
    return {
        "name": name,
        "branch": branch,
        "college": college,
        "sector": sector,
        "missing": missing,
        "prompt_1": prompt,
    }


async def _overview(session: AsyncSession, student_id: uuid.UUID) -> dict[str, Any]:
    enrolment, p1 = await _enrolment_and_phase(session, student_id)
    cfg = await _config(session)
    roles = await _roles(session, enrolment.id)
    ids = [r.id for r in roles]
    findings = await _findings(session, ids)
    counts = await _listing_counts(session, ids)
    role_views = [_role_out(r, findings[r.id], counts[r.id]) for r in roles]
    preferred = next((r for r in role_views if r["is_preferred"]), None)
    core = [f["name"] for f in (preferred["skills"] if preferred else []) if f["is_core"]]
    marked = {
        row.step_key: row.completed_at
        for row in (
            await session.execute(
                select(Phase1StepProgress).where(Phase1StepProgress.enrolment_id == enrolment.id)
            )
        ).scalars()
    }
    submissions = list(
        (
            await session.execute(
                select(Phase1PdfSubmission)
                .where(Phase1PdfSubmission.enrolment_id == enrolment.id)
                .order_by(Phase1PdfSubmission.attempt_no.desc())
            )
        ).scalars()
    )
    latest = submissions[0] if submissions else None
    approved = any(s.status is PdfSubmissionStatus.APPROVED for s in submissions)
    profile = await _profile_details(session, student_id)

    n_roles = len(roles)
    n_researched = sum(1 for r in role_views if r["research_completed"])
    n_findings = sum(1 for r in role_views if r["findings_complete"])
    n_listings = sum(counts.values())
    # Extracted data counts as saved only when it came from the approved PDF and is complete.
    data_saved = approved and n_roles == ROLE_LIMIT and n_findings == ROLE_LIMIT and n_listings > 0
    selection_missing = _selection_missing(preferred is not None, len(core), cfg["min_core_skills"])
    auto_done = {"pdf_upload": data_saved}
    steps = []
    for step in STEPS:
        if step.completion == "auto":
            done = auto_done[step.key]
            done_at = None
        else:
            done = step.key in marked
            done_at = marked.get(step.key)
        item: dict[str, Any] = {
            "number": step.number,
            "key": step.key,
            "title": step.title,
            "completion": step.completion,
            "instructions": list(step.instructions),
            "completed": done,
            "completed_at": done_at,
            "prompt": None,
        }
        if step.prompt == 1:
            item["prompt"] = {
                "number": 1,
                "text": profile["prompt_1"],
                "missing_fields": profile["missing"],
            }
        elif step.prompt == 2:
            item["prompt"] = {"number": 2, "text": MASTER_PROMPT_2, "missing_fields": []}
        steps.append(item)

    instruction_steps = [s for s in steps if s["completion"] == "self"]
    if approved:
        status = "approved"
    elif latest is None:
        status = "not_submitted"
    else:
        status = latest.status.value
    return {
        "phase": {
            "status": p1.status.value,
            "completed_at": p1.completed_at,
            "completed_by_validation": p1.completion_mode is CompletionMode.AUTOMATED_VALIDATION,
        },
        "editable": _editable(p1),
        "profile": {k: profile[k] for k in ("name", "branch", "college", "sector", "missing")},
        "steps": steps,
        "roles": {
            "count": n_roles,
            "limit": ROLE_LIMIT,
            "researched": n_researched,
            "findings_complete": n_findings,
            "listings": n_listings,
        },
        # Separate statuses: a checkbox never stands in for validation or extraction.
        "statuses": {
            "instruction_steps_completed": sum(1 for s in instruction_steps if s["completed"]),
            "instruction_steps_total": len(instruction_steps),
            "pdf_uploaded": bool(submissions),
            "pdf_validated": approved,
            "data_saved": data_saved,
            "selection_complete": data_saved and not selection_missing,
            "phase_complete": p1.status is PhaseStatus.COMPLETED,
        },
        "preferred_role": {"id": preferred["id"], "title": preferred["title"]}
        if preferred
        else None,
        "core_skills": core,
        "upload": {
            "ready": _editable(p1) and not approved,
            "missing": _upload_blockers(p1, approved),
        },
        "selection": {
            "ready": data_saved and _editable(p1),
            "missing": selection_missing,
            "min_core_skills": cfg["min_core_skills"],
        },
        "submission": {
            "status": status,
            "attempts": len(submissions),
            "latest": _submission_out(latest, full=True) if latest else None,
        },
        "next_action": _next_action(
            steps,
            status,
            profile["missing"],
            completed=p1.status is PhaseStatus.COMPLETED,
            data_saved=data_saved,
            selection_missing=selection_missing,
        ),
        "settings": cfg,
    }


def _selection_missing(has_preferred: bool, n_core: int, min_core: int) -> list[str]:
    missing = []
    if not has_preferred:
        missing.append("Choose your preferred role.")
    if n_core < min_core:
        missing.append(f"Choose at least {min_core} core skill(s) from your preferred role.")
    return missing


def _upload_blockers(p1: StudentPhaseProgress, approved: bool) -> list[str]:
    if approved:
        return ["Your PDF has already been validated and its information saved."]
    if not _editable(p1):
        return ["Phase 1 is not open for submissions."]
    return []


def _next_action(
    steps: list[dict[str, Any]],
    status: str,
    profile_missing: list[str],
    *,
    completed: bool,
    data_saved: bool,
    selection_missing: list[str],
) -> dict[str, Any]:
    if completed:
        return {"step": None, "label": "Phase 1 is complete. Continue to Phase 2."}
    if profile_missing:
        return {
            "step": 1,
            "label": "Complete your profile: " + ", ".join(profile_missing) + ".",
        }
    if data_saved:
        if selection_missing:
            return {"step": 9, "label": "Choose your preferred role and core skills."}
        return {"step": None, "label": "Your Phase 1 work is saved."}
    if status == "rejected":
        return {"step": 10, "label": "Fix the issues in your PDF and upload a corrected file."}
    for s in steps:
        if not s["completed"] and s["completion"] == "self":
            return {"step": s["number"], "label": s["title"]}
    return {"step": 10, "label": "Upload your consolidated PDF."}


# --- request bodies -------------------------------------------------------------------------


class PreferredIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role_id: uuid.UUID


class CoreSkillsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    finding_ids: list[uuid.UUID] = Field(max_length=FINDINGS_PER_KIND)


# --- student: overview and steps ------------------------------------------------------------


@student_router.get("")
async def overview(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    return await _overview(session, principal.id)


@student_router.post("/steps/{step_key}")
async def mark_step(
    step_key: str,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    if step_key not in SELF_STEP_KEYS:
        raise NotFoundError("Unknown step, or the step completes automatically.")
    enrolment, _ = await _writable(session, principal)
    if step_key == "academic_background":
        missing = (await _profile_details(session, principal.id))["missing"]
        if missing:
            raise ConflictError(
                "Complete your profile first: " + ", ".join(missing) + ".",
                code="profile_incomplete",
            )
    exists = await session.get(Phase1StepProgress, (enrolment.id, step_key))
    if exists is None:
        session.add(
            Phase1StepProgress(
                enrolment_id=enrolment.id, step_key=step_key, student_id=principal.id
            )
        )
        await session.commit()
    return await _overview(session, principal.id)


@student_router.delete("/steps/{step_key}")
async def unmark_step(
    step_key: str,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    if step_key not in SELF_STEP_KEYS:
        raise NotFoundError("Unknown step, or the step completes automatically.")
    enrolment, _ = await _writable(session, principal)
    await session.execute(
        delete(Phase1StepProgress).where(
            Phase1StepProgress.enrolment_id == enrolment.id,
            Phase1StepProgress.step_key == step_key,
        )
    )
    await session.commit()
    return await _overview(session, principal.id)


# --- student: roles and findings ------------------------------------------------------------


async def _roles_payload(session: AsyncSession, enrolment_id: uuid.UUID) -> dict[str, Any]:
    roles = await _roles(session, enrolment_id)
    ids = [r.id for r in roles]
    findings = await _findings(session, ids)
    counts = await _listing_counts(session, ids)
    return {
        "items": [_role_out(r, findings[r.id], counts[r.id]) for r in roles],
        "limit": ROLE_LIMIT,
    }


@student_router.get("/roles")
async def list_roles(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    enrolment, _ = await _enrolment_and_phase(session, principal.id)
    return await _roles_payload(session, enrolment.id)


@student_router.get("/roles/{role_id}/listings")
async def list_role_listings(
    role_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """The company/job listings extracted from the student's approved PDF for one of their roles."""
    enrolment, _ = await _enrolment_and_phase(session, principal.id)
    role = await _own_role(session, enrolment.id, role_id)
    return {"role": {"id": role.id, "sequence": role.sequence, "title": role.title},
            "items": [_listing_out(x) for x in await _listings(session, role.id)]}  # fmt: skip


async def _require_saved_data(session: AsyncSession, enrolment_id: uuid.UUID) -> None:
    if await _approved_submission(session, enrolment_id) is None:
        raise ConflictError(
            "Upload your consolidated PDF first. Your roles and their top skills come from it.",
            code="pdf_not_approved",
        )


@student_router.put("/preferred-role")
async def set_preferred_role(
    body: PreferredIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    enrolment, _ = await _writable(session, principal, lock=True)
    await _require_saved_data(session, enrolment.id)
    role = await _own_role(session, enrolment.id, body.role_id)
    if not role.is_preferred:
        role_ids = select(Phase1StudentRole.id).where(
            Phase1StudentRole.enrolment_id == enrolment.id
        )
        # Core skills belong to the preferred role: changing it clears the previous choice.
        await session.execute(
            update(Phase1RoleFinding)
            .where(Phase1RoleFinding.student_role_id.in_(role_ids))
            .values(is_core=False)
        )
        await session.execute(
            update(Phase1StudentRole)
            .where(Phase1StudentRole.enrolment_id == enrolment.id)
            .values(is_preferred=False)
        )
        await session.execute(
            update(Phase1StudentRole)
            .where(Phase1StudentRole.id == role.id)
            .values(is_preferred=True)
        )
        await session.commit()
    session.expire_all()
    return await _overview(session, principal.id)


@student_router.put("/core-skills")
async def set_core_skills(
    body: CoreSkillsIn,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    enrolment, _ = await _writable(session, principal, lock=True)
    await _require_saved_data(session, enrolment.id)
    preferred = (
        await session.execute(
            select(Phase1StudentRole).where(
                Phase1StudentRole.enrolment_id == enrolment.id,
                Phase1StudentRole.is_preferred.is_(True),
            )
        )
    ).scalar_one_or_none()
    if preferred is None:
        raise ConflictError("Choose your preferred role first.", code="preferred_role_required")
    skills = [
        f
        for f in (await _findings(session, [preferred.id]))[preferred.id]
        if f.kind is SkillKind.SKILL
    ]
    wanted = set(body.finding_ids)
    if len(wanted) != len(body.finding_ids) or not wanted <= {f.id for f in skills}:
        raise ValidationFailedError(
            "Core skills must be chosen from your preferred role's top skills."
        )
    minimum = (await _config(session))["min_core_skills"]
    if len(wanted) < minimum:
        raise ValidationFailedError(f"Choose at least {minimum} core skill(s).")
    for f in skills:
        f.is_core = f.id in wanted
    await _complete_if_ready(session, principal.id, enrolment.id)
    await session.commit()
    session.expire_all()
    return await _overview(session, principal.id)


# --- student: PDF submission ----------------------------------------------------------------


def _storage_path(settings: Settings, storage_key: str) -> Path:
    return storage.resolve(settings, storage_key)


def _write_file(path: Path, data: bytes) -> None:
    storage.write_atomic(path, data)


async def _read_upload(file: UploadFile, max_bytes: int) -> bytes:
    return await storage.read_capped(
        file,
        max_bytes,
        lambda: FileRejectedError(
            f"The PDF is larger than the {max_bytes // (1024 * 1024)} MB limit.",
            code="file_too_large",
            status_code=413,
        ),
    )


async def _expire_stale(session: AsyncSession, enrolment_id: uuid.UUID) -> None:
    """A validation interrupted by a server stop is closed as rejected so it cannot block."""
    stale = (
        await session.execute(
            select(Phase1PdfSubmission).where(
                Phase1PdfSubmission.enrolment_id == enrolment_id,
                Phase1PdfSubmission.status == PdfSubmissionStatus.UNDER_VALIDATION,
                Phase1PdfSubmission.submitted_at < datetime.now(UTC) - STALE_VALIDATION,
            )
        )
    ).scalars()
    for s in stale:
        err = {
            "code": "validation_interrupted",
            "message": "Validation was interrupted. Upload the file again.",
        }
        s.status = PdfSubmissionStatus.REJECTED
        s.validated_at = datetime.now(UTC)
        s.errors = [err]
        s.validation_report = {"decision": "rejected", "errors": [err]}
        s.validator_version = VALIDATOR_VERSION


@student_router.post("/submissions", status_code=201)
async def upload_submission(
    request: Request,
    file: Annotated[UploadFile, File()],
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> dict[str, Any]:
    # 1. Authorisation, consent, phase state, prerequisites (all server-side).
    enrolment, _p1 = await _writable(session, principal, lock=True)
    cfg = await _config(session)
    if await _approved_submission(session, enrolment.id) is not None:
        # The approved PDF's extracted data is the student's record; it is never overwritten.
        raise ConflictError(
            "Your PDF has already been validated and its information saved.",
            code="already_approved",
        )
    await _expire_stale(session, enrolment.id)
    busy = await session.scalar(
        select(func.count())
        .select_from(Phase1PdfSubmission)
        .where(
            Phase1PdfSubmission.enrolment_id == enrolment.id,
            Phase1PdfSubmission.status == PdfSubmissionStatus.UNDER_VALIDATION,
        )
    )
    if busy:
        raise ConflictError("Your previous upload is still being validated.", code="busy")
    recent = await session.scalar(
        select(func.count())
        .select_from(Phase1PdfSubmission)
        .where(
            Phase1PdfSubmission.enrolment_id == enrolment.id,
            Phase1PdfSubmission.submitted_at > datetime.now(UTC) - timedelta(hours=1),
        )
    )
    if (recent or 0) >= MAX_UPLOADS_PER_HOUR:
        raise TooManyAttemptsError("Too many uploads in the last hour. Try again later.")

    # 2. File checks that do not need parsing. Nothing is stored for these.
    name = Path(file.filename or "").name[:255]
    if not name.lower().endswith(".pdf"):
        raise FileRejectedError("Upload a .pdf file.", code="not_pdf")
    max_bytes = cfg["pdf_max_mb"] * 1024 * 1024
    data = await _read_upload(file, max_bytes)
    if not data:
        raise FileRejectedError("The file is empty.", code="empty_file")
    if not data.startswith(b"%PDF-"):
        raise FileRejectedError("The file is not a PDF document.", code="not_pdf")

    # 3. Store the file under a server-generated key and record the attempt.
    submission_id = uuid.uuid4()
    storage_key = f"phase1/{principal.id}/{submission_id}.pdf"
    path = _storage_path(settings, storage_key)
    await asyncio.to_thread(_write_file, path, data)
    attempt = (
        await session.scalar(
            select(func.coalesce(func.max(Phase1PdfSubmission.attempt_no), 0)).where(
                Phase1PdfSubmission.enrolment_id == enrolment.id
            )
        )
        or 0
    ) + 1
    submission = Phase1PdfSubmission(
        id=submission_id,
        enrolment_id=enrolment.id,
        student_id=principal.id,
        attempt_no=attempt,
        status=PdfSubmissionStatus.UNDER_VALIDATION,
        storage_key=storage_key,
        original_name=name,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
    )
    session.add(submission)
    await audit.record(
        session,
        action="phase1.pdf_submitted",
        entity_type="phase1_pdf_submission",
        entity_id=submission_id,
        actor_id=principal.id,
        actor_role=UserRole.STUDENT,
        after={"attempt_no": attempt, "size_bytes": len(data)},
        ip_address=client_ip(request),
    )
    try:
        await session.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise

    # 4. Deterministic validation and extraction (no AI, no network), off the event loop.
    vcfg = ValidationConfig(
        max_bytes=max_bytes,
        max_pages=cfg["pdf_max_pages"],
        min_records_per_role=cfg["min_records_per_role"],
        min_description_chars=cfg["min_description_chars"],
    )
    try:
        report = await asyncio.wait_for(
            asyncio.to_thread(validate_pdf, data, vcfg),
            timeout=settings.pdf_validation_timeout_seconds,
        )
    except TimeoutError:
        report = _failure_report(
            "validation_timeout",
            "The PDF took too long to check. Reduce its size (for example, remove images) and upload again.",
        )
    except Exception:  # pragma: no cover - the engine catches parser errors itself
        report = _failure_report(
            "validation_failed",
            "The PDF could not be checked. Export it again from Word and upload again.",
        )
    # 5. Record the result and, if approved, save the extracted data in the same transaction.
    return await _record_result(session, principal.id, submission_id, report)


def _failure_report(code: str, message: str) -> dict[str, Any]:
    err = {"code": code, "message": message}
    return {
        "validator_version": VALIDATOR_VERSION,
        "decision": "rejected",
        "page_count": None,
        "summary": {},
        "roles": [],
        "errors": [err],
        "warnings": [],
        "extraction": {},
    }


async def _record_result(
    session: AsyncSession,
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    report: dict[str, Any],
) -> dict[str, Any]:
    # The extracted text is persisted in phase1_role_listings, not duplicated in the report.
    extracted = report.pop("extracted", None)
    enrolment, p1 = await _enrolment_and_phase(session, student_id, lock=True)
    submission = await session.get(Phase1PdfSubmission, submission_id, with_for_update=True)
    if submission is None:  # pragma: no cover
        raise NotFoundError("Submission not found.")
    if report["decision"] == "approved" and await _approved_submission(session, enrolment.id):
        report["decision"] = "rejected"
        report["errors"] = [
            *report["errors"],
            {"code": "already_approved", "message": "A PDF has already been approved."},
        ]
    if report["decision"] == "approved" and not _editable(p1):
        report["decision"] = "rejected"
        report["errors"] = [
            *report["errors"],
            {"code": "phase_locked", "message": "Phase 1 is not open for submissions."},
        ]

    approved = report["decision"] == "approved"
    submission.status = PdfSubmissionStatus.APPROVED if approved else PdfSubmissionStatus.REJECTED
    submission.validated_at = datetime.now(UTC)
    submission.validation_report = report
    submission.errors = report["errors"]
    submission.warnings = report["warnings"]
    submission.validator_version = report["validator_version"]
    submission.page_count = report.get("page_count")
    await audit.record(
        session,
        action="phase1.pdf_validated",
        entity_type="phase1_pdf_submission",
        entity_id=submission.id,
        actor_id=None,
        after={
            "status": submission.status.value,
            "errors": len(report["errors"]),
            "warnings": len(report["warnings"]),
            "validator_version": submission.validator_version,
        },
    )
    if approved:
        # Approval and the extracted data are one unit: if saving fails, nothing is kept and
        # the attempt is recorded as rejected instead.
        try:
            await session.flush()
            await _save_extracted(session, enrolment.id, student_id, submission.id, extracted)
            await session.flush()
        except DBAPIError:
            await session.rollback()
            return await _reject_after_failure(
                session,
                student_id,
                submission_id,
                report,
                "save_failed",
                "Your PDF passed validation but its information could not be saved. Upload it again.",
            )
    await _notify_pdf(session, student_id, submission_id, report)
    await session.commit()
    session.expire_all()
    refreshed = await session.get(Phase1PdfSubmission, submission_id)
    if refreshed is None:  # pragma: no cover
        raise NotFoundError("Submission not found.")
    return {
        "submission": _submission_out(refreshed, full=True),
        "overview": await _overview(session, student_id),
    }


async def _notify_pdf(
    session: AsyncSession,
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    report: dict[str, Any],
) -> None:
    """One notification per validated PDF, stored with the validation result."""
    if report["decision"] == "approved":
        await notifications.notify(
            session,
            student_id,
            notifications.Kind.PDF_APPROVED,
            "Research PDF validated",
            "Your roles, skills and tools were saved. Next, choose your preferred role and "
            "core skills.",
            dedupe_key=f"pdf:{submission_id}",
            link="/student/phase-1/roles",
            phase=1,
        )
        return
    errors = report.get("errors") or []
    first = str(errors[0].get("message", "")).rstrip(".") if errors else ""
    count = f"{len(errors)} problem{'s' if len(errors) != 1 else ''} found"
    detail = f": {first[:180]}" if first else ""
    await notifications.notify(
        session,
        student_id,
        notifications.Kind.PDF_REJECTED,
        "Research PDF not accepted",
        f"{count}{detail}. See the results and upload a corrected PDF.",
        dedupe_key=f"pdf:{submission_id}",
        link="/student/phase-1/submission",
        phase=1,
    )


async def _save_extracted(
    session: AsyncSession,
    enrolment_id: uuid.UUID,
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    extracted: dict[str, Any] | None,
) -> None:
    """Write the approved PDF's roles, top skills/tools and listings. Runs inside the approving
    transaction. Role rows that already exist (from the earlier manual-entry flow) are reused
    by number rather than deleted; their skills/tools are replaced by the validated ones."""
    if not extracted or len(extracted.get("roles", [])) != ROLE_LIMIT:
        raise ValueError("an approved report must carry all extracted roles")
    existing = {r.sequence: r for r in await _roles(session, enrolment_id)}
    old_titles = {seq: r.title for seq, r in existing.items()}
    if existing:
        # Move current titles aside so renumbered titles never collide on the unique index.
        for r in existing.values():
            r.title = f"~{r.id}"
            r.is_preferred = False
        await session.flush()
    now = datetime.now(UTC)
    roles: list[tuple[Phase1StudentRole, dict[str, Any]]] = []
    for item in extracted["roles"]:
        seq = int(item["sequence"])
        role = existing.get(seq)
        if role is None:
            role = Phase1StudentRole(enrolment_id=enrolment_id, student_id=student_id, sequence=seq)
            session.add(role)
        elif normalise(old_titles[seq]) != normalise(item["title"]):
            role.eligibility = None  # notes about a different role no longer apply
            role.notes = None
        role.title = item["title"]
        role.research_completed_at = now
        role.is_preferred = False
        roles.append((role, item))
    await session.flush()
    await session.execute(
        delete(Phase1RoleFinding).where(
            Phase1RoleFinding.student_role_id.in_([r.id for r, _ in roles])
        )
    )
    for role, item in roles:
        for kind, names in ((SkillKind.SKILL, item["skills"]), (SkillKind.TOOL, item["tools"])):
            for rank, name in enumerate(names, start=1):
                session.add(
                    Phase1RoleFinding(student_role_id=role.id, kind=kind, rank=rank, name=name)
                )
        for n, x in enumerate(item["listings"], start=1):
            session.add(
                Phase1RoleListing(
                    student_role_id=role.id,
                    student_id=student_id,
                    submission_id=submission_id,
                    listing_no=n,
                    company_name=x["company"],
                    job_title=x["job_title"],
                    job_description=x["description"],
                    key_skills=x["key_skills"],
                    page_number=x["page"],
                    content_hash=x["content_hash"],
                )
            )


async def _complete_if_ready(
    session: AsyncSession, student_id: uuid.UUID, enrolment_id: uuid.UUID
) -> None:
    """Complete Phase 1 once the approved PDF's data is saved and the student has chosen a
    preferred role and enough core skills. The phase engine re-checks every requirement."""
    approved = await _approved_submission(session, enrolment_id)
    if approved is None:
        return
    await session.flush()
    try:
        await phases.complete_by_validation(session, student_id, 1, evidence_id=approved.id)
    except (phases.RequirementsNotMetError, phases.PhaseStateError):
        return  # not ready yet: the overview lists what is missing


async def _reject_after_failure(
    session: AsyncSession,
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    report: dict[str, Any],
    code: str,
    message: str,
) -> dict[str, Any]:
    await _enrolment_and_phase(session, student_id, lock=True)
    submission = await session.get(Phase1PdfSubmission, submission_id, with_for_update=True)
    if submission is None:  # pragma: no cover
        raise NotFoundError("Submission not found.")
    err = {"code": code, "message": message}
    report["decision"] = "rejected"
    report["errors"] = [*report["errors"], err]
    submission.status = PdfSubmissionStatus.REJECTED
    submission.validated_at = datetime.now(UTC)
    submission.validation_report = report
    submission.errors = report["errors"]
    submission.warnings = report["warnings"]
    submission.validator_version = report["validator_version"]
    submission.page_count = report.get("page_count")
    await audit.record(
        session,
        action="phase1.pdf_validated",
        entity_type="phase1_pdf_submission",
        entity_id=submission.id,
        after={"status": "rejected", "reason": code},
    )
    await _notify_pdf(session, student_id, submission_id, report)
    await session.commit()
    session.expire_all()
    refreshed = await session.get(Phase1PdfSubmission, submission_id)
    if refreshed is None:  # pragma: no cover
        raise NotFoundError("Submission not found.")
    return {
        "submission": _submission_out(refreshed, full=True),
        "overview": await _overview(session, student_id),
    }


async def _submissions(session: AsyncSession, student_id: uuid.UUID) -> list[Phase1PdfSubmission]:
    enrolment, _ = await _enrolment_and_phase(session, student_id)
    return list(
        (
            await session.execute(
                select(Phase1PdfSubmission)
                .where(Phase1PdfSubmission.enrolment_id == enrolment.id)
                .order_by(Phase1PdfSubmission.attempt_no.desc())
            )
        ).scalars()
    )


async def _own_submission(
    session: AsyncSession, student_id: uuid.UUID, submission_id: uuid.UUID
) -> Phase1PdfSubmission:
    s = await session.get(Phase1PdfSubmission, submission_id)
    if s is None or s.student_id != student_id:
        raise NotFoundError("Submission not found.")
    return s


def _file_response(settings: Settings, s: Phase1PdfSubmission) -> FileResponse:
    path = _storage_path(settings, s.storage_key)
    if not path.is_file():
        raise NotFoundError("File not found.")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=f"phase1-research-attempt-{s.attempt_no}.pdf",
        content_disposition_type="attachment",
    )


@student_router.get("/submissions")
async def list_submissions(
    principal: Principal = Depends(student_only), session: AsyncSession = Depends(get_session)
) -> dict[str, Any]:
    return {"items": [_submission_out(s) for s in await _submissions(session, principal.id)]}


@student_router.get("/submissions/{submission_id}")
async def get_submission(
    submission_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    return _submission_out(await _own_submission(session, principal.id, submission_id), full=True)


@student_router.get("/submissions/{submission_id}/file")
async def download_submission(
    submission_id: uuid.UUID,
    principal: Principal = Depends(student_only),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> FileResponse:
    return _file_response(settings, await _own_submission(session, principal.id, submission_id))


# --- staff (read-only) ----------------------------------------------------------------------


@staff_router.get("/{student_id}/phase-1")
async def staff_overview(
    student_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    enrolment, _ = await _enrolment_and_phase(session, student_id)
    return {
        "overview": await _overview(session, student_id),
        "roles": (await _roles_payload(session, enrolment.id))["items"],
        "submissions": [_submission_out(s) for s in await _submissions(session, student_id)],
    }


@staff_router.get("/{student_id}/phase-1/submissions/{submission_id}")
async def staff_submission(
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    await ensure_student_in_scope(session, principal, student_id)
    return _submission_out(await _own_submission(session, student_id, submission_id), full=True)


@staff_router.get("/{student_id}/phase-1/submissions/{submission_id}/file")
async def staff_submission_file(
    student_id: uuid.UUID,
    submission_id: uuid.UUID,
    principal: Principal = Depends(staff),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings_dep),
) -> FileResponse:
    await ensure_student_in_scope(session, principal, student_id)
    return _file_response(settings, await _own_submission(session, student_id, submission_id))
