"""Migrations against real PostgreSQL: apply, undo, step-wise round trips, model drift.

These run first (file order) and always leave the test database at head.
"""

from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import pool, text
from sqlalchemy.engine import URL, Connection
from sqlalchemy.ext.asyncio import create_async_engine

import app.models  # noqa: F401
from alembic import command
from app.db.base import Base
from tests.integration.conftest import run_async

pytestmark = pytest.mark.db

M1_TABLES = {
    "users", "auth_sessions", "auth_tokens", "consents",
    "institutions", "cohorts", "student_profiles", "mentor_profiles", "mentor_assignments",
    "enrolments", "guardian_consents",
    "phase_settings", "phase_requirements", "student_phase_progress", "phase_reviews",
    "notifications", "email_deliveries", "audit_logs", "background_jobs", "system_settings",
}  # fmt: skip
M1_ENUMS = 14
PHASE1_TABLES = {
    "career_roles", "skills", "career_role_skills", "organizations", "research_sources",
    "job_listings", "job_listing_roles", "job_listing_skills", "role_market_analyses",
    "analysis_listings", "recommendation_runs", "career_recommendations", "career_selections",
    "roadmaps", "roadmap_items", "ai_generations",
}  # fmt: skip
PHASE1_CORE_TABLES = {
    "phase1_student_roles", "phase1_role_findings", "phase1_step_progress",
    "phase1_pdf_submissions", "phase1_role_listings",
}  # fmt: skip
PHASE2_TABLES = {
    "phase2_projects", "phase2_milestones", "phase2_tasks", "phase2_task_windows",
    "phase2_task_completions", "phase2_evidence",
}  # fmt: skip
PHASE3_TABLES = {"phase3_step_progress", "phase3_repositories"}
PHASE4_TABLES = {
    "phase4_responses", "phase4_project_stories", "phase4_practice_sessions", "phase4_checks",
    "phase4_self_assessments",
}  # fmt: skip
ALL_TABLES = (
    M1_TABLES | PHASE1_TABLES | PHASE1_CORE_TABLES | PHASE2_TABLES | PHASE3_TABLES | PHASE4_TABLES
)
ALL_ENUMS = M1_ENUMS + 21 + 1 + 3 + 1 + 1
EXPECTED_REVISIONS = [
    "0001_extensions_roles_enums",
    "0002_identity",
    "0003_people_admission",
    "0004_phase_framework",
    "0005_system",
    "0006_reference_data",
    "0007_phase1_discovery",
    "0008_phase1_core_enums",
    "0009_phase1_core_tables",
    "0010_phase1_role_listings",
    "0011_phase2_process_management",
    "0012_phase3_digital_footprint",
    "0013_phase4_communication",
    "0014_phase2_completion",
    "0015_notification_dedupe",
]


def _query(url: URL, sql: str) -> Any:
    async def go() -> Any:
        engine = create_async_engine(url, poolclass=pool.NullPool)
        try:
            async with engine.connect() as conn:
                return (await conn.execute(text(sql))).all()
        finally:
            await engine.dispose()

    return run_async(go())


def _tables(url: URL) -> set[str]:
    rows = _query(url, "SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
    return {r[0] for r in rows} - {"alembic_version"}


def _enum_count(url: URL) -> int:
    rows = _query(
        url,
        "SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace "
        "WHERE t.typtype = 'e' AND n.nspname = 'public'",
    )
    return int(rows[0][0])


def test_revision_chain_is_exactly_the_six_approved_migrations(alembic_cfg: Config) -> None:
    script = ScriptDirectory.from_config(alembic_cfg)
    chain = [rev.revision for rev in reversed(list(script.walk_revisions("base", "heads")))]
    assert chain == EXPECTED_REVISIONS
    assert len(script.get_heads()) == 1


def test_head_has_exactly_the_approved_tables(migrator_url: URL) -> None:
    assert _tables(migrator_url) == ALL_TABLES
    assert len(ALL_TABLES) == 54
    assert _enum_count(migrator_url) == ALL_ENUMS


def test_full_downgrade_then_upgrade(alembic_cfg: Config, migrator_url: URL) -> None:
    command.downgrade(alembic_cfg, "base")
    assert _tables(migrator_url) == set()
    assert _enum_count(migrator_url) == 0
    functions = _query(
        migrator_url,
        "SELECT proname FROM pg_proc WHERE proname IN "
        "('app_forbid_update_delete', 'app_guard_phase_status')",
    )
    assert functions == []
    command.upgrade(alembic_cfg, "head")
    assert _tables(migrator_url) == ALL_TABLES


def test_each_migration_round_trips(alembic_cfg: Config, migrator_url: URL) -> None:
    command.downgrade(alembic_cfg, "base")
    for revision in EXPECTED_REVISIONS:
        command.upgrade(alembic_cfg, revision)
        command.downgrade(alembic_cfg, "-1")
        command.upgrade(alembic_cfg, revision)
    current = _query(migrator_url, "SELECT version_num FROM alembic_version")
    assert current == [(EXPECTED_REVISIONS[-1],)]


def test_models_match_migrations_no_drift(migrator_url: URL) -> None:
    def compare(conn: Connection) -> list[Any]:
        ctx = MigrationContext.configure(conn, opts={"compare_type": True})
        return list(compare_metadata(ctx, Base.metadata))

    async def go() -> list[Any]:
        engine = create_async_engine(migrator_url, poolclass=pool.NullPool)
        try:
            async with engine.connect() as conn:
                return await conn.run_sync(compare)
        finally:
            await engine.dispose()

    diffs = run_async(go())
    assert diffs == [], f"models and migrations differ: {diffs}"


def test_phase2_completion_migration_round_trip(alembic_cfg: Config, migrator_url: URL) -> None:
    """0014 changes reference data only: downgrade restores the exact previous requirement rows,
    re-upgrade adds no duplicates, and no other table's rows change."""
    reqs_sql = (
        "SELECT phase_number, code, title, evaluator, params::text, is_system, is_mandatory, "
        "is_active, sort_order FROM phase_requirements ORDER BY phase_number, code"
    )

    def row_counts() -> dict[str, int]:
        return {
            t: int(_query(migrator_url, f'SELECT count(*) FROM "{t}"')[0][0])  # noqa: S608
            for t in sorted(ALL_TABLES - {"phase_requirements"})
        }

    command.downgrade(alembic_cfg, "0013_phase4_communication")
    before_reqs = _query(migrator_url, reqs_sql)
    before_counts = row_counts()
    assert ("released_tasks_approved",) in [(r[1],) for r in before_reqs if r[0] == 2 and r[7]]
    command.upgrade(alembic_cfg, "0014_phase2_completion")
    assert row_counts() == before_counts
    command.downgrade(alembic_cfg, "0013_phase4_communication")
    assert _query(migrator_url, reqs_sql) == before_reqs
    assert row_counts() == before_counts
    command.upgrade(alembic_cfg, "head")
    dupes = _query(
        migrator_url,
        "SELECT phase_number, code FROM phase_requirements GROUP BY 1, 2 HAVING count(*) > 1",
    )
    assert dupes == []
    assert _query(
        migrator_url, "SELECT count(*) FROM phase_requirements WHERE phase_number = 2 AND is_active"
    ) == [(8,)]


def _exec(url: URL, sql: str) -> None:
    async def go() -> None:
        engine = create_async_engine(url, poolclass=pool.NullPool)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(sql))
        finally:
            await engine.dispose()

    run_async(go())


def test_notification_dedupe_migration_round_trip(alembic_cfg: Config, migrator_url: URL) -> None:
    """0015 adds one nullable column and a partial unique index; existing notifications are
    kept unchanged through downgrade and upgrade."""
    cols_sql = (
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'notifications' "
        "ORDER BY column_name"
    )
    idx_sql = "SELECT indexname FROM pg_indexes WHERE tablename = 'notifications' ORDER BY 1"
    command.downgrade(alembic_cfg, "0014_phase2_completion")
    assert "dedupe_key" not in [r[0] for r in _query(migrator_url, cols_sql)]
    _exec(
        migrator_url,
        "WITH u AS (INSERT INTO users (id, email, password_hash, role, full_name, status, "
        "created_via) VALUES (gen_random_uuid(), 'mig-0015@example.com', 'x', 'student', "
        "'[SYNTHETIC] Migration', 'active', 'self_registration') RETURNING id) "
        "INSERT INTO notifications (id, user_id, type, title) "
        "SELECT gen_random_uuid(), id, 'test', '[SYNTHETIC] kept' FROM u",
    )
    command.upgrade(alembic_cfg, "0015_notification_dedupe")
    assert "dedupe_key" in [r[0] for r in _query(migrator_url, cols_sql)]
    assert "uq_notifications_user_dedupe" in [r[0] for r in _query(migrator_url, idx_sql)]
    kept = "SELECT title, dedupe_key FROM notifications WHERE type = 'test'"
    assert _query(migrator_url, kept) == [("[SYNTHETIC] kept", None)]
    command.downgrade(alembic_cfg, "0014_phase2_completion")
    assert _query(migrator_url, "SELECT title FROM notifications WHERE type = 'test'") == [
        ("[SYNTHETIC] kept",)
    ]
    assert "uq_notifications_user_dedupe" not in [r[0] for r in _query(migrator_url, idx_sql)]
    command.upgrade(alembic_cfg, "head")
    _exec(migrator_url, "DELETE FROM notifications WHERE type = 'test'")
    _exec(migrator_url, "DELETE FROM users WHERE email = 'mig-0015@example.com'")


def test_reference_data_after_upgrade(migrator_url: URL) -> None:
    phases = _query(
        migrator_url,
        "SELECT phase_number, duration_days, deadline_policy::text FROM phase_settings "
        "WHERE career_role_id IS NULL ORDER BY phase_number",
    )
    assert phases == [(1, None, "soft"), (2, None, "soft"), (3, None, "soft"), (4, None, "soft")]
    settings = dict(
        _query(migrator_url, "SELECT key, value FROM system_settings")  # type: ignore[arg-type]
    )
    assert settings["registration.minimum_age"] == 16
    assert settings["legal.guardian_consent_method_approved"] is False
    assert settings["registration.self_signup_enabled"] is True
    schema = _query(
        migrator_url,
        "SELECT value_schema FROM system_settings WHERE key = 'registration.minimum_age'",
    )[0][0]
    assert schema == {"type": "integer", "minimum": 16, "maximum": 21}
    reqs = _query(
        migrator_url,
        "SELECT phase_number, count(*) FROM phase_requirements WHERE is_system GROUP BY 1 ORDER BY 1",
    )
    assert reqs == [(1, 5), (2, 8), (3, 1), (4, 6)]
    p2_active = _query(
        migrator_url,
        "SELECT code FROM phase_requirements WHERE phase_number = 2 AND is_active "
        "ORDER BY sort_order",
    )
    assert [r[0] for r in p2_active] == [
        "p2_active_project",
        "p2_milestones",
        "p2_active_tasks",
        "p2_daily_completion",
        "p2_weekly_completion",
        "p2_quarterly_completion",
        "p2_completed_periods",
        "p2_evidence_on_completed_task",
    ]
    # The original Phase 2 requirement (migration 0007) is kept, deactivated.
    assert _query(
        migrator_url,
        "SELECT code, is_system FROM phase_requirements WHERE phase_number = 2 AND NOT is_active",
    ) == [("released_tasks_approved", False)]
    p4_active = _query(
        migrator_url,
        "SELECT code FROM phase_requirements WHERE phase_number = 4 AND is_active "
        "ORDER BY sort_order",
    )
    assert [r[0] for r in p4_active] == [
        "p4_introductions",
        "p4_project_stories",
        "p4_speaking_practice",
        "p4_professional_communication",
        "p4_interview_answers",
        "p4_final_showcase",
    ]
    # The original Phase 4 requirements (migration 0007) are kept, deactivated.
    p4_old = _query(
        migrator_url,
        "SELECT code FROM phase_requirements WHERE phase_number = 4 AND NOT is_active "
        "ORDER BY code",
    )
    assert [r[0] for r in p4_old] == ["assessments_passed", "modules_completed"]
    p1_active = _query(
        migrator_url,
        "SELECT code FROM phase_requirements WHERE phase_number = 1 AND is_active "
        "ORDER BY sort_order",
    )
    assert [r[0] for r in p1_active] == [
        "roles_recorded",
        "findings_recorded",
        "preferred_role_selected",
        "core_skills_selected",
        "research_pdf_approved",
    ]
    # Earlier Phase 1 requirements are kept (deactivated), not deleted.
    old = _query(
        migrator_url,
        "SELECT count(*) FROM phase_requirements WHERE phase_number = 1 AND NOT is_active",
    )
    assert old == [(4,)]
    assert settings["phase1.pdf_max_mb"] == 20
    assert settings["phase1.min_records_per_role"] == 1
    sources = dict(_query(migrator_url, "SELECT code, is_enabled FROM research_sources"))
    assert sources == {
        "manual_private": True,
        "adzuna": False,
        "jooble": False,
        "gov_official": False,
    }


def test_constraint_names_follow_convention_without_double_prefix(migrator_url: URL) -> None:
    bad = _query(
        migrator_url,
        "SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace "
        "AND conname ~ '^(ck|uq|fk|pk)_[a-z0-9_]*_(ck|uq|fk|pk)_'",
    )
    assert bad == []
