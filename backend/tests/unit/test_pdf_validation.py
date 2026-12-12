"""Deterministic Phase 1 PDF validation and extraction (app/engines/pdf_validation.py) on
generated PDFs."""

from typing import Any

import pytest

from app.engines.pdf_validation import (
    VALIDATOR_VERSION,
    ValidationConfig,
    content_hash,
    validate_pdf,
)
from tests.pdf_factory import (
    Analysis,
    Record,
    build_pdf,
    encrypted_pdf,
    role_titles,
    scanned_like_pdf,
)

CFG = ValidationConfig(
    max_bytes=20 * 1024 * 1024, max_pages=500, min_records_per_role=1, min_description_chars=30
)
TITLES = role_titles()


def codes(report: dict[str, Any]) -> list[str]:
    return [e["code"] for e in report["errors"]]


def check(data: bytes, cfg: ValidationConfig = CFG) -> dict[str, Any]:
    return validate_pdf(data, cfg)


@pytest.mark.parametrize("layout", ["table", "labelled", "keyvalue"])
@pytest.mark.parametrize("analysis", ["numbered", "inline", "table"])
def test_valid_pdf_is_approved_in_every_supported_layout(layout: str, analysis: str) -> None:
    report = check(build_pdf(TITLES, layout=layout, analysis=analysis))  # type: ignore[arg-type]
    assert report["decision"] == "approved", report["errors"]
    assert report["errors"] == []
    assert report["summary"]["roles_found"] == 20
    assert report["summary"]["records_complete"] == 40
    assert report["summary"]["roles_with_analysis"] == 20
    assert report["validator_version"] == VALIDATOR_VERSION
    assert all(r["passed"] for r in report["roles"])


def test_approved_report_carries_the_extracted_data() -> None:
    report = check(build_pdf(TITLES))
    roles = report["extracted"]["roles"]
    assert [r["sequence"] for r in roles] == list(range(1, 21))
    assert roles[2]["title"] == "Test Role 3"
    assert roles[2]["skills"] == [f"Test Skill 3-{k}" for k in range(1, 6)]
    assert roles[2]["tools"] == [f"Test Tool 3-{k}" for k in range(1, 6)]
    listing = roles[2]["listings"][1]
    assert listing["company"] == "Test Company 3-2"
    assert listing["job_title"] == "Test Position 3-2"
    assert listing["description"].endswith("Reference 3-2.")
    assert listing["key_skills"] == "Skill A, Skill B, Tool C"
    assert listing["page"] >= 1
    assert listing["content_hash"] == content_hash(
        listing["company"], listing["job_title"], listing["description"]
    )


def test_rejected_report_has_no_extracted_data() -> None:
    assert "extracted" not in check(build_pdf(TITLES, skip_roles={4}))


def test_heading_variants_and_case_are_accepted() -> None:
    data = build_pdf(TITLES, heading=lambda i, t: f"ROLE {i} - {t.upper()}")
    report = check(data)
    assert report["decision"] == "approved", report["errors"]
    assert report["extracted"]["roles"][0]["title"] == "TEST ROLE 1"


def test_plain_numbered_lines_are_not_role_headings() -> None:
    # "3. Test Role 3" could be an analysis item, so the word "Role" is required.
    report = check(build_pdf(TITLES, heading=lambda i, t: f"{i}. {t}"))
    assert report["decision"] == "rejected"
    assert codes(report).count("role_missing") == 20


def test_missing_role_is_rejected_and_named() -> None:
    report = check(build_pdf(TITLES, skip_roles={7}))
    assert report["decision"] == "rejected"
    assert codes(report) == ["role_missing"]
    assert report["errors"][0]["role"] == 7
    assert "Role 7" in report["errors"][0]["message"]
    assert report["summary"]["roles_found"] == 19
    role7 = report["roles"][6]
    assert role7["found"] is False and role7["passed"] is False


def test_same_number_for_two_roles_is_rejected() -> None:
    report = check(build_pdf(TITLES, heading=lambda i, t: f"Role {3 if i == 4 else i}: {t}"))
    assert "duplicate_role_number" in codes(report)
    assert "role_missing" in codes(report)  # role 4 never appears


def test_same_title_for_two_numbers_is_rejected() -> None:
    report = check(
        build_pdf(TITLES, heading=lambda i, t: f"Role {i}: {'Test Role 1' if i == 2 else t}")
    )
    # Role 2's only heading is the duplicate, so Role 2 is also reported as missing.
    assert codes(report) == ["duplicate_role_title", "role_missing"]


def test_role_number_above_twenty_is_rejected() -> None:
    report = check(build_pdf([*TITLES, "Test Role 21"]))
    assert codes(report) == ["role_number_out_of_range"]


@pytest.mark.parametrize("field", ["company", "job_title", "description", "key_skills"])
@pytest.mark.parametrize("layout", ["table", "labelled"])
def test_each_missing_field_is_reported(field: str, layout: str) -> None:
    def drop(role: int, recs: list[Record]) -> list[Record]:
        if role == 3:
            recs[1] = {k: v for k, v in recs[1].items() if k != field}
        return recs

    report = check(build_pdf(TITLES, layout=layout, mutate=drop))  # type: ignore[arg-type]
    assert report["decision"] == "rejected"
    err = next(e for e in report["errors"] if e["code"] == "record_incomplete")
    assert err["role"] == 3 and err["record"] == 2
    assert err["missing"] == [field]
    assert report["roles"][2]["records_complete"] == 1


def test_short_description_is_incomplete() -> None:
    def shorten(role: int, recs: list[Record]) -> list[Record]:
        if role == 1:
            recs[0]["description"] = "Too short"
        return recs

    err = check(build_pdf(TITLES, mutate=shorten))["errors"][0]
    assert err["code"] == "record_incomplete" and err["description_too_short"] is True


def test_over_long_field_is_rejected_not_truncated() -> None:
    def lengthen(role: int, recs: list[Record]) -> list[Record]:
        if role == 2:
            recs[0]["company"] = "Test Company " + "x" * 200
        return recs

    report = check(build_pdf(TITLES, layout="labelled", mutate=lengthen))
    assert codes(report) == ["record_field_too_long"]


def test_role_with_no_records_is_rejected() -> None:
    def empty(role: int, recs: list[Record]) -> list[Record]:
        return [] if role == 20 else recs

    report = check(build_pdf(TITLES, layout="labelled", mutate=empty))
    assert codes(report) == ["role_insufficient_records"]
    assert report["errors"][0]["role"] == 20


def test_minimum_records_per_role_setting_is_enforced() -> None:
    cfg = ValidationConfig(CFG.max_bytes, CFG.max_pages, 3, CFG.min_description_chars)
    report = check(build_pdf(TITLES, records_per_role=2), cfg)
    assert report["decision"] == "rejected"
    assert set(codes(report)) == {"role_insufficient_records"}
    assert len(report["errors"]) == 20


def test_duplicate_record_within_a_role_is_an_error() -> None:
    def dup(role: int, recs: list[Record]) -> list[Record]:
        return [*recs, dict(recs[0])] if role == 5 else recs

    report = check(build_pdf(TITLES, mutate=dup))
    assert codes(report) == ["duplicate_record"]
    assert report["errors"][0]["role"] == 5 and report["errors"][0]["record"] == 3


def test_duplicate_record_across_roles_is_only_a_warning() -> None:
    shared = {
        "company": "Test Company Shared",
        "job_title": "Test Position Shared",
        "description": "Placeholder shared description used only in automated tests.",
        "key_skills": "Skill A",
    }

    def share(role: int, recs: list[Record]) -> list[Record]:
        return [*recs, dict(shared)] if role in (1, 2) else recs

    report = check(build_pdf(TITLES, mutate=share))
    assert report["decision"] == "approved"
    assert [w["code"] for w in report["warnings"]] == ["duplicate_across_roles"]


def test_missing_analysis_is_rejected_for_every_role() -> None:
    report = check(build_pdf(TITLES, analysis="none"))
    assert set(codes(report)) == {"analysis_incomplete"}
    assert len(report["errors"]) == 40  # skills and tools, for each of the 20 roles


@pytest.mark.parametrize("kind", ["skills", "tools"])
def test_incomplete_analysis_is_rejected(kind: str) -> None:
    def cut(role: int, found: Analysis) -> Analysis:
        if role == 8:
            found[kind] = found[kind][:3]
        return found

    report = check(build_pdf(TITLES, mutate_analysis=cut))
    assert codes(report) == ["analysis_incomplete"]
    err = report["errors"][0]
    assert err["role"] == 8 and err["kind"] == kind[:-1] and err["found"] == 3
    assert report["roles"][7][kind] == found_names(8, kind)[:3]


def found_names(role: int, kind: str) -> list[str]:
    label = "Skill" if kind == "skills" else "Tool"
    return [f"Test {label} {role}-{k}" for k in range(1, 6)]


def test_repeated_analysis_items_count_once() -> None:
    def repeat(role: int, found: Analysis) -> Analysis:
        if role == 1:
            found["skills"] = [*found["skills"][:4], found["skills"][0]]
        return found

    report = check(build_pdf(TITLES, mutate_analysis=repeat))
    assert codes(report) == ["analysis_incomplete"]


def test_extra_analysis_items_use_the_first_five_with_a_warning() -> None:
    def extra(role: int, found: Analysis) -> Analysis:
        if role == 1:
            found["tools"] = [*found["tools"], "Test Tool 1-6"]
        return found

    report = check(build_pdf(TITLES, mutate_analysis=extra))
    assert report["decision"] == "approved"
    assert [w["code"] for w in report["warnings"]] == ["analysis_extra_items"]
    assert report["extracted"]["roles"][0]["tools"] == found_names(1, "tools")


def test_not_a_pdf_is_rejected() -> None:
    assert codes(check(b"PK\x03\x04 this is a zip or docx")) == ["not_pdf"]


def test_malformed_pdf_is_rejected() -> None:
    report = check(b"%PDF-1.7\n%broken file with no objects or xref\n")
    assert report["decision"] == "rejected"
    assert codes(report) == ["malformed"]


def test_truncated_pdf_is_rejected() -> None:
    data = build_pdf(TITLES)
    assert check(data[: len(data) // 3])["decision"] == "rejected"


def test_oversized_pdf_is_rejected() -> None:
    small = ValidationConfig(1024, CFG.max_pages, 1, 30)
    assert codes(check(build_pdf(TITLES), small)) == ["too_large"]


def test_too_many_pages_is_rejected() -> None:
    few = ValidationConfig(CFG.max_bytes, 1, 1, 30)
    assert codes(check(build_pdf(TITLES), few)) == ["too_many_pages"]


def test_scanned_pdf_requires_text_readable_file() -> None:
    report = check(scanned_like_pdf())
    assert codes(report) == ["not_text_readable"]
    assert "text-readable PDF" in report["errors"][0]["message"]


def test_encrypted_pdf_is_rejected() -> None:
    assert codes(check(encrypted_pdf(TITLES))) == ["encrypted"]


def test_records_before_first_heading_are_not_counted() -> None:
    from fpdf import FPDF

    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", size=9)
    for line in 3 * (
        "Company Name: Test Company 0",
        "Job Title: Test Position 0",
        "Job Description: Placeholder job description used only in automated tests here.",
        "Key Skills: Skill A",
    ):
        pdf.multi_cell(0, 5, line, new_x="LMARGIN", new_y="NEXT")
    report = check(bytes(pdf.output()))
    assert report["decision"] == "rejected"
    assert report["extraction"]["records_outside_roles"] == 3
    assert codes(report).count("role_missing") == 20


def test_validation_is_deterministic() -> None:
    data = build_pdf(TITLES, skip_roles={2, 9})
    assert check(data) == check(data)
