"""Phase 2 (Process Management) completion: student-driven, server-evaluated requirements.

Revision ID: 0014_phase2_completion
Revises: 0013_phase4_communication

Reference data only; no table, column or student data is changed. The Phase 2 requirement
`released_tasks_approved` (migration 0007) has no evaluator and can never be met; it is
deactivated, not deleted, and eight system requirements are added, one per approved criterion
(evaluated by app/services/phase2_completion.py). Downgrade deletes the eight rows and restores
the original requirement exactly.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0014_phase2_completion"
down_revision: str | None = "0013_phase4_communication"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_CODES = ("released_tasks_approved",)

# (code, title, evaluator, params) — titles and targets match app/services/phase2_completion.py.
NEW_REQUIREMENTS: list[tuple[str, str, str, dict[str, int]]] = [
    ("p2_active_project", "Active simulation project", "phase2_active_project", {"min": 1}),
    ("p2_milestones", "Milestones in your active project", "phase2_milestones", {"min": 3}),
    ("p2_active_tasks", "Active tasks in your active project", "phase2_active_tasks", {"min": 5}),
    ("p2_daily_completion", "Daily task completed", "phase2_daily_completion", {"min": 1}),
    ("p2_weekly_completion", "Weekly task completed", "phase2_weekly_completion", {"min": 1}),
    ("p2_quarterly_completion", "Quarterly task completed", "phase2_quarterly_completion",
     {"min": 1}),
    ("p2_completed_periods", "Completed task periods (distinct)", "phase2_completed_periods",
     {"min": 3}),
    ("p2_evidence_on_completed_task", "Evidence linked to a completed task",
     "phase2_evidence_on_completed_task", {"min": 1}),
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


def upgrade() -> None:
    # Superseded requirement (migration 0007): deactivated, not deleted.
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 2, _reqs.c.code.in_(OLD_CODES))
        .values(is_system=False, is_active=False)
    )
    # UNIQUE (phase_number, code) refuses a second copy of any row.
    op.bulk_insert(
        _reqs,
        [
            {
                "phase_number": 2,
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


def downgrade() -> None:
    op.execute(
        _reqs.delete().where(
            _reqs.c.phase_number == 2, _reqs.c.code.in_([r[0] for r in NEW_REQUIREMENTS])
        )
    )
    op.execute(
        _reqs.update()
        .where(_reqs.c.phase_number == 2, _reqs.c.code.in_(OLD_CODES))
        .values(is_system=True, is_active=True)
    )
