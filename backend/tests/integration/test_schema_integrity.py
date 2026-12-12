"""Database-enforced business rules, exercised as the real app role against PostgreSQL.

Covers: role-typed ownership, composite consistency FKs, one-active rules, guardian consent
relationships, the phase-engine-only status guard, append-only audit/history tables, and
least-privilege grants. Every test runs in a rolled-back transaction.
"""

import json
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import pool, text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from tests.integration.conftest import (
    CHECK_VIOLATION,
    FK_VIOLATION,
    INSUFFICIENT_PRIVILEGE,
    UNIQUE_VIOLATION,
    create_enrolment,
    create_mentor,
    create_student,
    create_user,
    expect_db_error,
    set_phase_engine,
)

pytestmark = [pytest.mark.db, pytest.mark.anyio]


async def _insert_progress(
    conn: AsyncConnection,
    enrolment_id: uuid.UUID,
    student_id: uuid.UUID,
    phase: int = 1,
    status: str = "in_progress",
) -> uuid.UUID:
    pid = uuid.uuid4()
    await conn.execute(
        text(
            "INSERT INTO student_phase_progress "
            "(id, enrolment_id, student_id, phase_number, status, unlocked_at) "
            "VALUES (:id, :e, :s, :p, CAST(:st AS phase_status), now())"
        ),
        {"id": pid, "e": enrolment_id, "s": student_id, "p": phase, "st": status},
    )
    return pid


# --- connection identity --------------------------------------------------------------------


async def test_tests_run_as_least_privilege_app_role(app_conn: AsyncConnection) -> None:
    row = (await app_conn.execute(text("SELECT current_user, current_database()"))).one()
    assert tuple(row) == ("technetics_app", "technetics_test")
    is_super = (
        await app_conn.execute(text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user"))
    ).scalar()
    assert is_super is False


# --- ownership / role-typed integrity -------------------------------------------------------


async def test_student_profile_requires_a_student_user(app_conn: AsyncConnection) -> None:
    mentor_user = await create_user(app_conn, "mentor")
    async with expect_db_error(app_conn, FK_VIOLATION):
        await app_conn.execute(
            text(
                "INSERT INTO student_profiles (user_id, date_of_birth) VALUES (:id, '2000-01-01')"
            ),
            {"id": mentor_user},
        )
    await create_student(app_conn)  # a real student works


async def test_mentor_profile_requires_a_mentor_user(app_conn: AsyncConnection) -> None:
    student_user = await create_user(app_conn, "student")
    async with expect_db_error(app_conn, FK_VIOLATION):
        await app_conn.execute(
            text("INSERT INTO mentor_profiles (user_id) VALUES (:id)"), {"id": student_user}
        )


async def test_role_cannot_change_while_profile_exists(app_conn: AsyncConnection) -> None:
    sid = await create_student(app_conn)
    async with expect_db_error(app_conn, FK_VIOLATION):
        await app_conn.execute(text("UPDATE users SET role = 'admin' WHERE id = :id"), {"id": sid})


async def test_generated_role_column_cannot_be_written(app_conn: AsyncConnection) -> None:
    sid = await create_student(app_conn)
    async with expect_db_error(app_conn, "428C9"):  # generated_always
        await app_conn.execute(
            text("UPDATE student_profiles SET role = 'mentor' WHERE user_id = :id"), {"id": sid}
        )


async def test_mentor_assignment_roles_are_enforced(app_conn: AsyncConnection) -> None:
    admin = await create_user(app_conn, "admin")
    student_a, student_b = await create_student(app_conn), await create_student(app_conn)
    sql = text(
        "INSERT INTO mentor_assignments (mentor_id, student_id, assigned_by) VALUES (:m, :s, :by)"
    )
    async with expect_db_error(app_conn, FK_VIOLATION):  # a student cannot be a mentor
        await app_conn.execute(sql, {"m": student_a, "s": student_b, "by": admin})
    mentor = await create_mentor(app_conn)
    async with expect_db_error(app_conn, FK_VIOLATION):  # a mentor cannot be a student
        await app_conn.execute(sql, {"m": mentor, "s": mentor, "by": admin})


async def test_one_active_mentor_per_student(app_conn: AsyncConnection) -> None:
    admin = await create_user(app_conn, "admin")
    m1, m2, s = (
        await create_mentor(app_conn),
        await create_mentor(app_conn),
        await create_student(app_conn),
    )
    sql = text(
        "INSERT INTO mentor_assignments (mentor_id, student_id, assigned_by) VALUES (:m, :s, :by)"
    )
    await app_conn.execute(sql, {"m": m1, "s": s, "by": admin})
    async with expect_db_error(app_conn, UNIQUE_VIOLATION):
        await app_conn.execute(sql, {"m": m2, "s": s, "by": admin})
    # Ending the first assignment allows reassignment (history kept).
    await app_conn.execute(
        text("UPDATE mentor_assignments SET ended_at = now() WHERE student_id = :s"), {"s": s}
    )
    await app_conn.execute(sql, {"m": m2, "s": s, "by": admin})


# --- enrolments / admission -----------------------------------------------------------------


async def test_one_open_enrolment_per_student(app_conn: AsyncConnection) -> None:
    admin, s = await create_user(app_conn, "admin"), await create_student(app_conn)
    first = await create_enrolment(app_conn, s)
    async with expect_db_error(app_conn, UNIQUE_VIOLATION):
        await create_enrolment(app_conn, s)
    await app_conn.execute(
        text(
            "UPDATE enrolments SET status = 'rejected', decided_by = :a, decided_at = now() WHERE id = :e"
        ),
        {"a": admin, "e": first},
    )
    await create_enrolment(app_conn, s)  # a new application after rejection is allowed


async def test_admission_decision_must_be_attributed(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await create_enrolment(app_conn, s, status="admitted", decided_by=None)


async def test_enrolment_requires_student_profile(app_conn: AsyncConnection) -> None:
    mentor = await create_mentor(app_conn)
    async with expect_db_error(app_conn, FK_VIOLATION):
        await create_enrolment(app_conn, mentor)


async def test_onboarding_completion_requires_all_fields(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await app_conn.execute(
            text("UPDATE student_profiles SET onboarding_completed_at = now() WHERE user_id = :s"),
            {"s": s},
        )
    await app_conn.execute(
        text(
            "UPDATE student_profiles SET institution_name_other = 'Example College', "
            "qualification = 'B.Tech', specialization = 'CSE', passing_year = 2026, "
            "preferred_sector = 'private', onboarding_completed_at = now() WHERE user_id = :s"
        ),
        {"s": s},
    )


# --- guardian consent -----------------------------------------------------------------------


async def _consent(
    conn: AsyncConnection, student: uuid.UUID, status: str = "requested", **kw: object
) -> None:
    await conn.execute(
        text(
            "INSERT INTO guardian_consents (student_id, guardian_email, status, notice_version, "
            "expires_at, guardian_name, decided_at, revoked_at, scopes) VALUES (:s, :email, "
            "CAST(:st AS guardian_consent_status), 'v1', now() + interval '7 days', :name, "
            ":decided, :revoked, CAST(:scopes AS jsonb))"
        ),
        {
            "s": student,
            "email": f"guardian-{uuid.uuid4().hex[:8]}@example.test",
            "st": status,
            "name": kw.get("name"),
            "decided": kw.get("decided"),
            "revoked": kw.get("revoked"),
            "scopes": json.dumps(kw.get("scopes", {})),
        },
    )


async def test_guardian_consent_belongs_to_a_student(app_conn: AsyncConnection) -> None:
    mentor = await create_mentor(app_conn)
    async with expect_db_error(app_conn, FK_VIOLATION):
        await _consent(app_conn, mentor)


async def test_one_open_guardian_consent_per_student(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn, dob="2009-06-01")
    await _consent(app_conn, s)
    async with expect_db_error(app_conn, UNIQUE_VIOLATION):
        await _consent(app_conn, s)


async def test_granted_consent_must_record_decision_and_guardian(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn, dob="2009-06-01")
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await _consent(app_conn, s, status="granted")  # no decided_at / guardian name
    await _consent(
        app_conn,
        s,
        status="granted",
        name="[SYNTHETIC] Parent",
        decided=datetime.now(UTC),
        scopes={"platform": True, "ai_processing": False, "recordings": False},
    )


async def test_revoked_consent_must_record_revocation_time(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn, dob="2009-06-01")
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await _consent(app_conn, s, status="revoked")


async def test_consent_scopes_must_be_an_object(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn, dob="2009-06-01")
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await _consent(app_conn, s, scopes=["platform"])


# --- phase engine guard ---------------------------------------------------------------------


async def test_phase_rows_cannot_be_created_outside_the_engine(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    e = await create_enrolment(app_conn, s)
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await _insert_progress(app_conn, e, s)


async def test_phase_status_changes_only_through_the_engine(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    e = await create_enrolment(app_conn, s)
    await set_phase_engine(app_conn, True)
    pid = await _insert_progress(app_conn, e, s)
    await set_phase_engine(app_conn, False)

    # A direct status change (e.g. a buggy code path or a forged request) is rejected...
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("UPDATE student_phase_progress SET status = 'pending_review' WHERE id = :id"),
            {"id": pid},
        )
    # ...while non-status fields (e.g. the cached progress percentage) may be updated.
    await app_conn.execute(
        text("UPDATE student_phase_progress SET progress_pct = 40 WHERE id = :id"), {"id": pid}
    )
    # Inside the engine the transition is allowed.
    await set_phase_engine(app_conn, True)
    await app_conn.execute(
        text("UPDATE student_phase_progress SET status = 'pending_review' WHERE id = :id"),
        {"id": pid},
    )
    status = (
        await app_conn.execute(
            text("SELECT status FROM student_phase_progress WHERE id = :id"), {"id": pid}
        )
    ).scalar()
    assert status == "pending_review"


async def test_phase_flag_is_transaction_scoped(app_url: URL) -> None:
    """The engine flag set in one transaction must not exist in the next one."""
    engine = create_async_engine(app_url, poolclass=pool.NullPool)
    try:
        async with engine.connect() as conn:
            async with conn.begin():
                await set_phase_engine(conn, True)
                inside = (
                    await conn.execute(text("SELECT current_setting('app.phase_engine', true)"))
                ).scalar()
                assert inside == "on"
            # Same connection, new transaction: the flag is gone.
            async with conn.begin():
                after = (
                    await conn.execute(text("SELECT current_setting('app.phase_engine', true)"))
                ).scalar()
                assert after in (None, "")
    finally:
        await engine.dispose()


async def test_completed_phase_must_record_who_and_how(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    e = await create_enrolment(app_conn, s)
    await set_phase_engine(app_conn, True)
    pid = await _insert_progress(app_conn, e, s)
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await app_conn.execute(
            text("UPDATE student_phase_progress SET status = 'completed' WHERE id = :id"),
            {"id": pid},
        )


async def test_phase_progress_student_must_match_enrolment(app_conn: AsyncConnection) -> None:
    s1, s2 = await create_student(app_conn), await create_student(app_conn)
    e1 = await create_enrolment(app_conn, s1)
    await set_phase_engine(app_conn, True)
    async with expect_db_error(app_conn, FK_VIOLATION):
        await _insert_progress(app_conn, e1, s2)  # enrolment of s1, student s2


async def test_one_row_per_phase_per_enrolment(app_conn: AsyncConnection) -> None:
    s = await create_student(app_conn)
    e = await create_enrolment(app_conn, s)
    await set_phase_engine(app_conn, True)
    await _insert_progress(app_conn, e, s, phase=1)
    async with expect_db_error(app_conn, UNIQUE_VIOLATION):
        await _insert_progress(app_conn, e, s, phase=1)
    async with expect_db_error(app_conn, CHECK_VIOLATION):
        await _insert_progress(app_conn, e, s, phase=5)


# --- append-only history and audit ----------------------------------------------------------


async def _review(conn: AsyncConnection) -> uuid.UUID:
    s = await create_student(conn)
    e = await create_enrolment(conn, s)
    await set_phase_engine(conn, True)
    pid = await _insert_progress(conn, e, s)
    rid = uuid.uuid4()
    await conn.execute(
        text(
            "INSERT INTO phase_reviews (id, progress_id, action, to_status) "
            "VALUES (:id, :p, 'unlocked', 'in_progress')"
        ),
        {"id": rid, "p": pid},
    )
    return rid


async def test_phase_reviews_are_append_only_for_the_app(app_conn: AsyncConnection) -> None:
    rid = await _review(app_conn)
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("UPDATE phase_reviews SET comment = 'x' WHERE id = :id"), {"id": rid}
        )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("DELETE FROM phase_reviews WHERE id = :id"), {"id": rid})


async def test_phase_reviews_append_only_even_for_owner(migrator_conn: AsyncConnection) -> None:
    rid = await _review(migrator_conn)
    async with expect_db_error(migrator_conn, INSUFFICIENT_PRIVILEGE):  # trigger, not grants
        await migrator_conn.execute(
            text("UPDATE phase_reviews SET comment = 'x' WHERE id = :id"), {"id": rid}
        )
    async with expect_db_error(migrator_conn, INSUFFICIENT_PRIVILEGE):
        await migrator_conn.execute(text("DELETE FROM phase_reviews WHERE id = :id"), {"id": rid})


async def test_override_and_return_actions_need_a_reason(app_conn: AsyncConnection) -> None:
    rid = await _review(app_conn)
    pid = (
        await app_conn.execute(
            text("SELECT progress_id FROM phase_reviews WHERE id = :id"), {"id": rid}
        )
    ).scalar()
    for action in ("changes_requested", "override_completed", "reopened"):
        async with expect_db_error(app_conn, CHECK_VIOLATION):
            await app_conn.execute(
                text(
                    "INSERT INTO phase_reviews (progress_id, action, to_status, comment) "
                    "VALUES (:p, CAST(:a AS phase_review_action), 'in_progress', 'too short')"
                ),
                {"p": pid, "a": action},
            )


async def test_audit_log_insert_allowed_but_immutable(app_conn: AsyncConnection) -> None:
    actor = await create_user(app_conn, "admin")
    log_id = (
        await app_conn.execute(
            text(
                "INSERT INTO audit_logs (actor_id, actor_role, action, entity_type) "
                "VALUES (:a, 'admin', 'test.event', 'user') RETURNING id"
            ),
            {"a": actor},
        )
    ).scalar()
    assert isinstance(log_id, int)
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("UPDATE audit_logs SET action = 'x' WHERE id = :id"), {"id": log_id}
        )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("DELETE FROM audit_logs WHERE id = :id"), {"id": log_id})
    async with expect_db_error(app_conn, "428C9"):  # identity is GENERATED ALWAYS
        await app_conn.execute(
            text("INSERT INTO audit_logs (id, action, entity_type) VALUES (999999, 'x', 'y')")
        )


async def test_audit_log_immutable_even_for_owner(migrator_conn: AsyncConnection) -> None:
    log_id = (
        await migrator_conn.execute(
            text("INSERT INTO audit_logs (action, entity_type) VALUES ('t', 'x') RETURNING id")
        )
    ).scalar()
    async with expect_db_error(migrator_conn, INSUFFICIENT_PRIVILEGE):
        await migrator_conn.execute(
            text("UPDATE audit_logs SET action = 'y' WHERE id = :id"), {"id": log_id}
        )
    async with expect_db_error(migrator_conn, INSUFFICIENT_PRIVILEGE):
        await migrator_conn.execute(text("DELETE FROM audit_logs WHERE id = :id"), {"id": log_id})


async def test_consents_are_append_only(app_conn: AsyncConnection) -> None:
    u = await create_user(app_conn, "student")
    await app_conn.execute(
        text(
            "INSERT INTO consents (user_id, consent_type, document_version, granted) VALUES (:u, 'terms', 'v1', true)"
        ),
        {"u": u},
    )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("UPDATE consents SET granted = false WHERE user_id = :u"), {"u": u}
        )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("DELETE FROM consents WHERE user_id = :u"), {"u": u})


# --- least privilege ------------------------------------------------------------------------


async def test_app_role_cannot_hard_delete_users(app_conn: AsyncConnection) -> None:
    u = await create_user(app_conn, "student")
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("DELETE FROM users WHERE id = :u"), {"u": u})


async def test_app_role_can_update_but_not_create_or_delete_settings(
    app_conn: AsyncConnection,
) -> None:
    await app_conn.execute(
        text(
            "UPDATE system_settings SET value = '17'::jsonb WHERE key = 'registration.minimum_age'"
        )
    )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("INSERT INTO system_settings (key, value, value_schema) VALUES ('x', '1', '{}')")
        )
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text("DELETE FROM system_settings WHERE key = 'registration.minimum_age'")
        )


async def test_app_role_cannot_create_phase_settings_or_requirements(
    app_conn: AsyncConnection,
) -> None:
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("INSERT INTO phase_settings (phase_number) VALUES (1)"))
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(
            text(
                "INSERT INTO phase_requirements (phase_number, code, title, evaluator) VALUES (1, 'x', 'x', 'x')"
            )
        )


async def test_app_role_cannot_change_schema(app_conn: AsyncConnection) -> None:
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("CREATE TABLE intruder (x int)"))
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("ALTER TABLE users ADD COLUMN x int"))
    async with expect_db_error(app_conn, INSUFFICIENT_PRIVILEGE):
        await app_conn.execute(text("DROP TRIGGER trg_audit_logs_append_only ON audit_logs"))


# --- job queue constraint -------------------------------------------------------------------


async def test_job_dedupe_key_unique_only_while_open(app_conn: AsyncConnection) -> None:
    sql = text(
        "INSERT INTO background_jobs (kind, dedupe_key, status) VALUES ('send_email', 'k1', CAST(:st AS job_status))"
    )
    await app_conn.execute(sql, {"st": "queued"})
    async with expect_db_error(app_conn, UNIQUE_VIOLATION):
        await app_conn.execute(sql, {"st": "running"})
    await app_conn.execute(
        text("UPDATE background_jobs SET status = 'succeeded' WHERE dedupe_key = 'k1'")
    )
    await app_conn.execute(sql, {"st": "queued"})  # allowed again once the first finished
