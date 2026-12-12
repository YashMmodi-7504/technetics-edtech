"""Generate Phase 1 research PDFs for tests (fpdf2). Placeholder test data only — the company
and job names are obviously synthetic ("Test Company 1") and never presented to users."""

from __future__ import annotations

from collections.abc import Callable
from typing import Literal

from fpdf import FPDF

Record = dict[str, str]
DESCRIPTION = (
    "Placeholder job description used only in automated tests: analyse data, prepare "
    "reports and work with the team on assigned tasks."
)


def role_titles(n: int = 20) -> list[str]:
    return [f"Test Role {i}" for i in range(1, n + 1)]


def make_record(role_no: int, rec_no: int) -> Record:
    return {
        "company": f"Test Company {role_no}-{rec_no}",
        "job_title": f"Test Position {role_no}-{rec_no}",
        "description": f"{DESCRIPTION} Reference {role_no}-{rec_no}.",
        "key_skills": "Skill A, Skill B, Tool C",
    }


Analysis = dict[str, list[str]]


def make_analysis(role_no: int) -> Analysis:
    return {
        "skills": [f"Test Skill {role_no}-{k}" for k in range(1, 6)],
        "tools": [f"Test Tool {role_no}-{k}" for k in range(1, 6)],
    }


def build_pdf(
    titles: list[str],
    *,
    records_per_role: int = 2,
    layout: Literal["table", "labelled", "keyvalue"] = "table",
    skip_roles: set[int] | None = None,
    mutate: Callable[[int, list[Record]], list[Record]] | None = None,
    heading: Callable[[int, str], str] = lambda i, t: f"Role {i}: {t}",
    analysis: Literal["numbered", "inline", "table", "none"] = "numbered",
    mutate_analysis: Callable[[int, Analysis], Analysis] | None = None,
) -> bytes:
    """Build a consolidated research PDF. `mutate(role_no, records)` may alter a role's records;
    `mutate_analysis(role_no, analysis)` its Master Prompt 2 top skills/tools."""
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_font("Helvetica", size=14)
    pdf.cell(0, 10, "Phase 1 Job Research", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=9)
    for i, title in enumerate(titles, start=1):
        if skip_roles and i in skip_roles:
            continue
        records = [make_record(i, n) for n in range(1, records_per_role + 1)]
        if mutate:
            records = mutate(i, records)
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 9, heading(i, title), new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", size=9)
        if layout == "table":
            with pdf.table(col_widths=(35, 35, 80, 40), text_align="LEFT") as table:
                header = table.row()
                for h in ("Company Name", "Job Title", "Job Description", "Key Skills"):
                    header.cell(h)
                for rec in records:
                    row = table.row()
                    for key in ("company", "job_title", "description", "key_skills"):
                        row.cell(rec.get(key, ""))
        elif layout == "keyvalue":
            for rec in records:
                with pdf.table(
                    col_widths=(40, 150), text_align="LEFT", first_row_as_headings=False
                ) as table:
                    for label, key in (
                        ("Company Name", "company"),
                        ("Job Title", "job_title"),
                        ("Job Description", "description"),
                        ("Key Skills", "key_skills"),
                    ):
                        row = table.row()
                        row.cell(label)
                        row.cell(rec.get(key, ""))
                pdf.ln(3)
        else:
            for rec in records:
                for label, key in (
                    ("Company Name", "company"),
                    ("Job Title", "job_title"),
                    ("Job Description", "description"),
                    ("Key Skills", "key_skills"),
                ):
                    if key in rec:
                        pdf.multi_cell(0, 5, f"{label}: {rec[key]}", new_x="LMARGIN", new_y="NEXT")
                pdf.ln(3)
        found = make_analysis(i)
        if mutate_analysis:
            found = mutate_analysis(i, found)
        _write_analysis(pdf, found, analysis)
        pdf.ln(4)
    return bytes(pdf.output())


def _write_analysis(pdf: FPDF, found: Analysis, style: str) -> None:
    """Write a role's Master Prompt 2 analysis the way a student pastes it."""
    if style == "none":
        return
    pdf.ln(2)
    if style == "table":
        with pdf.table(col_widths=(95, 95), text_align="LEFT") as table:
            header = table.row()
            header.cell("Top 5 Skills")
            header.cell("Top 5 Tools")
            for k in range(max(len(found["skills"]), len(found["tools"]))):
                row = table.row()
                row.cell(found["skills"][k] if k < len(found["skills"]) else "")
                row.cell(found["tools"][k] if k < len(found["tools"]) else "")
        return
    for kind in ("skills", "tools"):
        items = found[kind]
        if style == "inline":
            pdf.multi_cell(0, 5, f"Top 5 {kind.capitalize()}: {', '.join(items)}",
                           new_x="LMARGIN", new_y="NEXT")  # fmt: skip
            continue
        pdf.multi_cell(0, 5, f"Top 5 {kind.capitalize()}:", new_x="LMARGIN", new_y="NEXT")
        for n, item in enumerate(items, start=1):
            pdf.multi_cell(0, 5, f"{n}. {item} - appears in most listings for this role.",
                           new_x="LMARGIN", new_y="NEXT")  # fmt: skip
            pdf.multi_cell(0, 5, "Evidence: mentioned in the job descriptions above.",
                           new_x="LMARGIN", new_y="NEXT")  # fmt: skip


def scanned_like_pdf() -> bytes:
    """A PDF with drawn shapes and almost no extractable text (stands in for a scan)."""
    pdf = FPDF()
    pdf.add_page()
    for k in range(20):
        pdf.rect(10 + k * 5, 10 + k * 8, 60, 30, style="F")
    pdf.set_font("Helvetica", size=8)
    pdf.cell(0, 5, "p1")
    return bytes(pdf.output())


def encrypted_pdf(titles: list[str]) -> bytes:
    pdf = FPDF()
    pdf.set_encryption(owner_password="owner-test", user_password="user-test")
    pdf.add_page()
    pdf.set_font("Helvetica", size=10)
    for t in titles:
        pdf.cell(0, 6, t, new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())
