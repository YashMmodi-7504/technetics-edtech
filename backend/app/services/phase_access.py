"""Which phases a student may open (doc phase-2-implementation-plan.md §3).

The access policy only *reads* phase status. It never changes status, history or completion,
so restoring sequential access is a configuration change with no data to repair.
"""

from typing import Literal

from app.core.errors import AppError
from app.models import StudentPhaseProgress
from app.models.enums import PhaseStatus

Policy = Literal["sequential", "open"]


class PhaseNotAccessibleError(AppError):
    status_code, code, title = 403, "phase_not_accessible", "Phase not accessible"


def can_access(policy: Policy, row: StudentPhaseProgress | None) -> bool:
    """`sequential`: the phase is unlocked. `open`: the student is admitted (has phase rows)."""
    if row is None:
        return False
    if policy == "open":
        return True
    return row.status is not PhaseStatus.LOCKED
