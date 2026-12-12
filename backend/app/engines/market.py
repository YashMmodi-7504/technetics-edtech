"""Deterministic market aggregation (doc 08 §1.1 rule 3: evidence numbers are never AI-made).

Input: verified listings for one role, each with its organization and tagged skills/tools.
Output: per-skill and per-tool counts of distinct organizations and listings, and a share.
"""

import uuid
from dataclasses import dataclass, field
from typing import Any

AGGREGATION_VERSION = "agg-1.0"
TOP_N = 5


@dataclass(frozen=True, slots=True)
class ListingFacts:
    listing_id: uuid.UUID
    organization_id: uuid.UUID
    skills: tuple[tuple[uuid.UUID, str, str], ...] = field(
        default_factory=tuple
    )  # (id, name, kind)


def aggregate(listings: list[ListingFacts], top_n: int = TOP_N) -> dict[str, Any]:
    orgs_total = len({lf.organization_id for lf in listings})
    per_skill: dict[uuid.UUID, dict[str, Any]] = {}
    for lf in listings:
        for skill_id, name, kind in lf.skills:
            entry = per_skill.setdefault(
                skill_id,
                {
                    "skill_id": str(skill_id),
                    "name": name,
                    "kind": kind,
                    "orgs": set(),
                    "listings": 0,
                },
            )
            entry["orgs"].add(lf.organization_id)
            entry["listings"] += 1

    def ranked(kind: str) -> list[dict[str, Any]]:
        rows = [e for e in per_skill.values() if e["kind"] == kind]
        rows.sort(key=lambda e: (-len(e["orgs"]), -e["listings"], e["name"].lower()))
        return [
            {
                "skill_id": e["skill_id"],
                "name": e["name"],
                "org_count": len(e["orgs"]),
                "listing_count": e["listings"],
                "pct": round(100 * len(e["orgs"]) / orgs_total, 1) if orgs_total else 0.0,
            }
            for e in rows[:top_n]
        ]

    return {
        "listings_analyzed": len(listings),
        "organizations_covered": orgs_total,
        "top_skills": ranked("skill"),
        "top_tools": ranked("tool"),
        "aggregation_version": AGGREGATION_VERSION,
    }
