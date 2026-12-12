"""Phase 4 (Communication Skills): written responses, project stories, speaking practice log,
optional checklist ticks and before/after self-assessments.

Revision ID: 0013_phase4_communication
Revises: 0012_phase3_digital_footprint

Additive and reversible. New: enum phase4_assessment_kind; tables phase4_responses,
phase4_project_stories, phase4_practice_sessions, phase4_checks, phase4_self_assessments; a
trigger that keeps a confirmed baseline self-assessment immutable. Reference data only: the
Phase 4 requirements `modules_completed` and `assessments_passed` (migration 0007) are
deactivated, not deleted, and six system requirements are added. No existing table is altered.
Plain text and numbers only: no file, media, binary or base64 columns.
See documentation/phase-4-implementation-plan.md §3.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0013_phase4_communication"
down_revision: str | None = "0012_phase3_digital_footprint"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "technetics_app"
ITEM_KEY_RE = r"^(intro|pc|iq|sc)\.[a-z0-9_.]{1,50}$"
CHECK_KEY_RE = r"^[a-z0-9_.]{1,60}$"
EXERCISE_KEYS = (
    "intro_30",
    "intro_60",
    "intro_120",
    "project_story",
    "interview_answer",
    "showcase",
    "free",
)
SPEAKING = ("pace", "tone", "clarity", "pauses", "confidence", "body_language")
ASSESSMENT = (
    "introduce_self",
    "explain_projects",
    "speak_confidently",
    "explain_simply",
    "answer_questions",
    "present_honestly",
)
STORY_5W1H = ("what", "why", "who", "when_text", "where_text", "how")
STORY_DETAIL = (
    "problem",
    "dataset_source",
    "tools",
    "methodology",
    "challenges",
    "solutions",
    "results",
    "limitations",
    "improvements",
)
OLD_CODES = ("modules_completed", "assessments_passed")
NEW_REQUIREMENTS = [
    ("p4_introductions", "Introductions written (30 seconds, 60 seconds, 2 minutes)",
     "phase4_introductions", {}),
    ("p4_project_stories", "Project stories complete (SQL, Python, Power BI)",
     "phase4_project_stories", {}),
    ("p4_speaking_practice", "Speaking practice sessions logged", "phase4_speaking_practice",
     {"min_sessions": 3}),
    ("p4_professional_communication", "Professional communication scenarios rewritten",
     "phase4_professional", {}),
    ("p4_interview_answers", "Interview answers written (technical, project, behavioural)",
     "phase4_interview", {"per_group": 4}),
    ("p4_final_showcase", "Final showcase prepared and self-assessments completed",
     "phase4_showcase", {}),
]  # fmt: skip

_reqs = sa.table(
    "phase_requirements",
    sa.column("phase_number", sa.SmallInteger),
    sa.column("code", sa.String),
    sa.column("title", sa.String),
    sa.column("evaluator", sa.String),
    sa.column("params", postgresql.JSONB),
    sa.column("sort_order", sa.SmallInteger),
    sa.column("is_system", sa.Boolean),
    sa.column("is_mandatory", sa.Boolean),
    sa.column("is_active", sa.Boolean),
)


def _created() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _updated() -> sa.Column:  # type: ignore[type-arg]
    return sa.Column(
        "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _enrolment_fk(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["enrolment_id", "student_id"],
        ["enrolments.id", "enrolments.student_id"],
        name=op.f(f"fk_{table}_enrolment_id_enrolments"),
    )


def _ratings(table: str, columns: tuple[str, ...]) -> list[sa.CheckConstraint]:
    return [
        sa.CheckConstraint(f"{c} BETWEEN 1 AND 5", name=op.f(f"ck_{table}_{c}_range"))
        for c in columns
    ]


def upgrade() -> None:
    postgresql.ENUM("baseline", "final", name="phase4_assessment_kind").create(op.get_bind())

    op.create_table(
        "phase4_responses",
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("item_key", sa.String(length=60), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("question", sa.String(length=300), nullable=True),
        sa.Column("response", sa.Text(), nullable=False),
        sa.Column("reflection", sa.String(length=1500), nullable=True),
        _created(),
        _updated(),
        sa.CheckConstraint(
            f"item_key ~ '{ITEM_KEY_RE}'", name=op.f("ck_phase4_responses_item_key_form")
        ),
        sa.CheckConstraint(
            "length(btrim(response)) BETWEEN 1 AND 4000",
            name=op.f("ck_phase4_responses_response_length"),
        ),
        _enrolment_fk("phase4_responses"),
        sa.PrimaryKeyConstraint("enrolment_id", "item_key", name=op.f("pk_phase4_responses")),
    )
    op.create_index("ix_phase4_responses_student_id", "phase4_responses", ["student_id"])

    op.create_table(
        "phase4_project_stories",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column(
            "category",
            postgresql.ENUM(name="phase3_repo_category", create_type=False),
            nullable=False,
        ),
        sa.Column("repo_slot", sa.SmallInteger(), nullable=True),
        sa.Column("repo_key", sa.String(length=141), nullable=False),
        *(
            sa.Column(c, sa.String(length=1500), server_default="", nullable=False)
            for c in STORY_5W1H
        ),
        *(
            sa.Column(c, sa.String(length=2000), server_default="", nullable=False)
            for c in STORY_DETAIL
        ),
        sa.Column("honesty_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        _created(),
        _updated(),
        sa.CheckConstraint(
            "repo_key = lower(repo_key) AND repo_key LIKE '%/%'",
            name=op.f("ck_phase4_project_stories_repo_key_form"),
        ),
        _enrolment_fk("phase4_project_stories"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase4_project_stories")),
        sa.UniqueConstraint(
            "enrolment_id", "category", name=op.f("uq_phase4_project_stories_enrolment_id_category")
        ),
    )
    # Same student and same category as the Phase 3 repository. If the Phase 3 slot is cleared,
    # only repo_slot becomes NULL (PostgreSQL 15+ column list): the story is kept and needs review.
    op.execute(
        "ALTER TABLE phase4_project_stories ADD CONSTRAINT fk_phase4_project_stories_repository "
        "FOREIGN KEY (enrolment_id, category, repo_slot) "
        "REFERENCES phase3_repositories (enrolment_id, category, slot) "
        "ON DELETE SET NULL (repo_slot)"
    )
    op.create_index(
        "ix_phase4_project_stories_student_id", "phase4_project_stories", ["student_id"]
    )

    op.create_table(
        "phase4_practice_sessions",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column("exercise_key", sa.String(length=40), nullable=False),
        sa.Column("duration_seconds", sa.SmallInteger(), nullable=False),
        *(sa.Column(c, sa.SmallInteger(), nullable=False) for c in SPEAKING),
        sa.Column("reflection", sa.String(length=800), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=False),
        _created(),
        sa.CheckConstraint(
            "exercise_key IN (" + ", ".join(f"'{k}'" for k in EXERCISE_KEYS) + ")",
            name=op.f("ck_phase4_practice_sessions_exercise_key_valid"),
        ),
        sa.CheckConstraint(
            "duration_seconds BETWEEN 10 AND 900",
            name=op.f("ck_phase4_practice_sessions_duration_range"),
        ),
        *_ratings("phase4_practice_sessions", SPEAKING),
        sa.CheckConstraint(
            "length(btrim(reflection)) BETWEEN 1 AND 800",
            name=op.f("ck_phase4_practice_sessions_reflection_length"),
        ),
        _enrolment_fk("phase4_practice_sessions"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_phase4_practice_sessions")),
    )
    op.create_index(
        "ix_phase4_practice_sessions_enrolment_id",
        "phase4_practice_sessions",
        ["enrolment_id", "created_at"],
    )
    op.create_index(
        "ix_phase4_practice_sessions_student_id", "phase4_practice_sessions", ["student_id"]
    )

    op.create_table(
        "phase4_checks",
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column("check_key", sa.String(length=60), nullable=False),
        sa.Column("student_id", sa.UUID(), nullable=False),
        sa.Column(
            "completed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            f"check_key ~ '{CHECK_KEY_RE}'", name=op.f("ck_phase4_checks_check_key_form")
        ),
        _enrolment_fk("phase4_checks"),
        sa.PrimaryKeyConstraint("enrolment_id", "check_key", name=op.f("pk_phase4_checks")),
    )

    op.create_table(
        "phase4_self_assessments",
        sa.Column("enrolment_id", sa.UUID(), nullable=False),
        sa.Column(
            "kind",
            postgresql.ENUM(name="phase4_assessment_kind", create_type=False),
            nullable=False,
        ),
        sa.Column("student_id", sa.UUID(), nullable=False),
        *(sa.Column(c, sa.SmallInteger(), nullable=False) for c in ASSESSMENT),
        sa.Column("note", sa.String(length=1000), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        _created(),
        _updated(),
        *_ratings("phase4_self_assessments", ASSESSMENT),
        sa.CheckConstraint(
            "kind <> 'baseline' OR confirmed_at IS NOT NULL",
            name=op.f("ck_phase4_self_assessments_baseline_confirmed"),
        ),
        _enrolment_fk("phase4_self_assessments"),
        sa.PrimaryKeyConstraint("enrolment_id", "kind", name=op.f("pk_phase4_self_assessments")),
    )
    # A confirmed baseline is the student's starting point: it can never be changed or removed.
    op.execute(
        """
        CREATE FUNCTION phase4_baseline_immutable() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.kind = 'baseline' THEN
                RAISE EXCEPTION 'phase4 baseline self-assessment is immutable'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
        END $$
        """
    )
    op.execute(
        "CREATE TRIGGER trg_phase4_baseline_immutable BEFORE UPDATE OR DELETE "
        "ON phase4_self_assessments FOR EACH ROW EXECUTE FUNCTION phase4_baseline_immutable()"
    )

    # Superseded Phase 4 requirements (migration 0007): deactivated, not deleted.
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 4, _reqs.c.code.in_(OLD_CODES))
        .values(is_system=False, is_active=False)
    )
    op.bulk_insert(
        _reqs,
        [
            {
                "phase_number": 4,
                "code": code,
                "title": title,
                "evaluator": evaluator,
                "params": params,
                "sort_order": 10 + i,
                "is_system": True,
                "is_mandatory": True,
                "is_active": True,
            }
            for i, (code, title, evaluator, params) in enumerate(NEW_REQUIREMENTS)
        ],
    )

    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON phase4_responses TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON phase4_project_stories TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, DELETE ON phase4_practice_sessions TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, DELETE ON phase4_checks TO {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT, UPDATE ON phase4_self_assessments TO {APP_ROLE}")


def downgrade() -> None:
    op.execute(
        _reqs.delete().where(
            _reqs.c.phase_number == 4, _reqs.c.code.in_([r[0] for r in NEW_REQUIREMENTS])
        )
    )
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 4, _reqs.c.code.in_(OLD_CODES))
        .values(is_system=True, is_active=True)
    )
    op.execute("DROP TRIGGER trg_phase4_baseline_immutable ON phase4_self_assessments")
    op.execute("DROP FUNCTION phase4_baseline_immutable()")
    op.drop_table("phase4_self_assessments")
    op.drop_table("phase4_checks")
    op.drop_index("ix_phase4_practice_sessions_student_id", table_name="phase4_practice_sessions")
    op.drop_index("ix_phase4_practice_sessions_enrolment_id", table_name="phase4_practice_sessions")
    op.drop_table("phase4_practice_sessions")
    op.drop_index("ix_phase4_project_stories_student_id", table_name="phase4_project_stories")
    op.drop_table("phase4_project_stories")
    op.drop_index("ix_phase4_responses_student_id", table_name="phase4_responses")
    op.drop_table("phase4_responses")
    postgresql.ENUM(name="phase4_assessment_kind").drop(op.get_bind())
