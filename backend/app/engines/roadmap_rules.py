"""Rule-based roadmap builder (used when no AI provider is configured).

Grounded in the role's published market analysis (top skills/tools by share of employers) and
its catalog core skills. Sequence: highest-demand foundations first, then portfolio projects,
then communication preparation. Always labelled rule-based.
"""

from dataclasses import dataclass
from typing import Any

METHOD_LABEL = "Rule-based roadmap (AI not configured) - built from verified job-market evidence"


@dataclass(frozen=True, slots=True)
class PlannedItem:
    item_type: str
    title: str
    description: str
    sequence: int
    priority: str
    target_week: int
    phase_number: int
    skill_id: str | None


def build(
    role_title: str,
    top_skills: list[dict[str, Any]],
    top_tools: list[dict[str, Any]],
    core: list[dict[str, Any]],  # [{skill_id, name, kind}]
) -> tuple[str, list[PlannedItem]]:
    seen: set[str] = set()
    ordered: list[dict[str, Any]] = []

    def add(entry: dict[str, Any], kind: str) -> None:
        if entry["skill_id"] not in seen:
            seen.add(entry["skill_id"])
            ordered.append(
                {
                    "skill_id": entry["skill_id"],
                    "name": entry["name"],
                    "kind": kind,
                    "pct": entry.get("pct"),
                }
            )

    # Interleave the most-demanded skill and tool so learning stays practical.
    for i in range(max(len(top_skills), len(top_tools))):
        if i < len(top_skills):
            add(top_skills[i], "skill")
        if i < len(top_tools):
            add(top_tools[i], "tool")
    for c in core:
        add(c, c["kind"])

    items: list[PlannedItem] = []
    week = 1
    for i, entry in enumerate(ordered):
        pct = entry.get("pct")
        evidence = (
            f" Required by {pct}% of employers in the verified sample." if pct is not None else ""
        )
        items.append(
            PlannedItem(
                item_type=entry["kind"],
                title=f"Learn {entry['name']}",
                description=(
                    f"Build working proficiency in {entry['name']} for the {role_title} role."
                    f"{evidence}"
                ),
                sequence=len(items) + 1,
                priority="high" if i < 3 else ("medium" if i < 6 else "low"),
                target_week=week,
                phase_number=1 if i < 2 else 2,
                skill_id=entry["skill_id"],
            )
        )
        week += 2
    for entry in ordered[:3]:
        items.append(
            PlannedItem(
                item_type="project",
                title=f"Portfolio project using {entry['name']}",
                description=f"Build and publish a project that demonstrates {entry['name']}.",
                sequence=len(items) + 1,
                priority="medium",
                target_week=week,
                phase_number=3,
                skill_id=entry["skill_id"],
            )
        )
        week += 2
    items.append(
        PlannedItem(
            item_type="milestone",
            title="Explain and defend your work",
            description="Prepare to explain your projects and technical decisions in interviews.",
            sequence=len(items) + 1,
            priority="medium",
            target_week=week,
            phase_number=4,
            skill_id=None,
        )
    )
    summary = (
        f"A {len(items)}-step plan for {role_title}, ordered by how often employers in the "
        "verified sample ask for each skill or tool. Your mentor can adjust it."
    )
    return summary, items
