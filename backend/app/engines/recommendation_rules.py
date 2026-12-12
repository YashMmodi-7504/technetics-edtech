"""Rule-based career matching (used when no AI provider is configured; decision 3 / X7).

Transparent and deterministic: an eligibility filter, then a score from three visible factors.
Output is always labelled "Rule-based match" — never presented as AI.
"""

from dataclasses import dataclass, field
from typing import Any

METHOD_LABEL = (
    "Rule-based match (AI not configured) - based on your education, interests "
    "and sector preference"
)
MAX_RECOMMENDATIONS = 20


@dataclass(frozen=True, slots=True)
class StudentFacts:
    qualification: str
    specialization: str
    preferred_sector: str  # private | government | both
    interests: frozenset[str] = field(default_factory=frozenset)


@dataclass(frozen=True, slots=True)
class RoleFacts:
    role_id: str
    title: str
    sector: str  # private | government | both
    criteria: dict[str, Any]
    core_skills: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Match:
    role_id: str
    fit_score: float
    rationale: str
    matching_factors: tuple[str, ...]
    gaps: tuple[str, ...]


def _norm(text: str) -> str:
    return text.strip().lower()


def is_eligible(student: StudentFacts, role: RoleFacts) -> bool:
    quals = [_norm(q) for q in role.criteria.get("qualifications", [])]
    specs = [_norm(s) for s in role.criteria.get("specializations", [])]
    if quals and _norm(student.qualification) not in quals:
        return False
    if specs and _norm(student.specialization) not in specs and "other" not in specs:
        return False
    sector_ok = student.preferred_sector == "both" or role.sector in (
        "both",
        student.preferred_sector,
    )
    return sector_ok


def score(student: StudentFacts, role: RoleFacts) -> Match:
    factors: list[str] = []
    gaps: list[str] = []
    points = 50.0  # eligibility met
    factors.append("Your qualification meets the eligibility criteria")

    related = set(role.criteria.get("related_interests", []))
    overlap = related & set(student.interests)
    if related:
        points += 35.0 * len(overlap) / len(related)
    if overlap:
        factors.append("Matches your career interests")
    else:
        gaps.append("Not among the career interests you selected")

    specs = [_norm(s) for s in role.criteria.get("specializations", [])]
    if specs and _norm(student.specialization) in specs:
        points += 15.0
        factors.append("Your specialisation is directly relevant")
    elif not specs:
        points += 7.5

    if role.core_skills:
        gaps.append("Core skills to build: " + ", ".join(role.core_skills[:5]))
    rationale = (
        f"{role.title} fits your profile on {len(factors)} of the rule-based criteria "
        "(eligibility, interests, specialisation). "
        "This is a rule-based match, not an AI assessment."
    )
    return Match(role.role_id, round(min(points, 100.0), 2), rationale, tuple(factors), tuple(gaps))


def recommend(student: StudentFacts, roles: list[RoleFacts]) -> tuple[list[RoleFacts], list[Match]]:
    """Returns (eligible roles, ranked matches). Never pads: fewer than 20 stays fewer."""
    eligible = [r for r in roles if is_eligible(student, r)]
    matches = sorted((score(student, r) for r in eligible), key=lambda m: (-m.fit_score, m.role_id))
    return eligible, matches[:MAX_RECOMMENDATIONS]
