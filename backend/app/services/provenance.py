"""Provenance labels returned with content (doc 08 §1, contract doc 16 §0).

One place decides how content is labelled, so the UI can never mislabel it:
- drafted (AI-assisted, unreviewed) content -> "Draft — pending Technetics review"
- staff-reviewed or staff-written content    -> "Technetics content"
- rule-based output                         -> labelled rule-based, never as AI
- verified market evidence                  -> counts + window
"""

from typing import Any

from app.models.enums_p1 import ContentOrigin, GenerationMethod

DRAFT_LABEL = "Draft — pending Technetics review"


def content(origin: ContentOrigin) -> dict[str, str]:
    if origin is ContentOrigin.AI_GENERATED:
        return {"kind": "draft_pending_review", "label": DRAFT_LABEL}
    return {"kind": "human_authored", "label": "Technetics content"}


def method(m: GenerationMethod, label: str) -> dict[str, str]:
    if m is GenerationMethod.AI:
        return {"kind": "ai_generated", "label": "AI-generated guidance — review with your mentor"}
    return {"kind": "rule_based", "label": label}


def evidence(
    listings: int, organizations: int, window_start: Any, window_end: Any, version: int
) -> dict[str, str]:
    return {
        "kind": "verified_evidence",
        "label": (
            f"Based on {listings} verified job listing{'s' if listings != 1 else ''} from "
            f"{organizations} organisation{'s' if organizations != 1 else ''} "
            f"({window_start:%d %b %Y} to {window_end:%d %b %Y}), analysis v{version}"
        ),
    }


def mentor_approved(reviewer_name: str, finalized_at: Any) -> dict[str, str]:
    return {
        "kind": "mentor_approved",
        "label": f"Reviewed by {reviewer_name}, {finalized_at:%d %b %Y}",
    }
