"""Deterministic validation and extraction of the Phase 1 consolidated research PDF.

No AI and no network: the result is a pure function of the uploaded bytes and the bounded
settings. The PDF is the student's only data entry for Phase 1: the 20 roles, every company/job
listing and each role's Master Prompt 2 analysis (top 5 skills, top 5 tools) are read from it.
See documentation/phase-1-implementation-plan.md §6.

Document format (layouts may be mixed in one file):
- Role headings: "Role N: <role title>" (also "Role N - …", "Role N. …"; N = 1..20). The word
  "Role" is required so that numbered analysis lists ("1. SQL") are never taken for headings.
  A table row with a single cell may also carry the heading.
- Listings under each heading, as either
  - tables whose header row names the columns (Company Name / Job Title / Job Description /
    Key Skills, with aliases); header-less tables that follow continue the previous mapping;
  - two-column "field | value" tables; or
  - labelled lines: "Company Name: …", "Job Title: …", "Job Description: …" (may continue on
    following lines), "Key Skills: …".
- Analysis under each heading: a "Top 5 Skills" label and a "Top 5 Tools" label, each followed
  by the items as a numbered list ("1. SQL - why it matters...") or comma-separated on the label's
  line; or a table with "Top 5 Skills" / "Top 5 Tools" column headings. Explanatory text between
  numbered items is ignored; the item name ends at the first ":", a spaced dash (hyphen, en or em) or "(".

Nothing is invented or silently dropped: everything that cannot be used is reported, and only a
document without errors yields `extracted` data for persistence.
"""

from __future__ import annotations

import hashlib
import io
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

VALIDATOR_VERSION = "p1-pdf-2.0"
ROLE_COUNT = 20
TOP_N = 5
LISTINGS_PER_ROLE_MAX = 100
ROLE_TITLE_MAX = 150
ITEM_NAME_MAX = 120
FIELD_MAX = {"company": 200, "job_title": 200, "description": 20000, "key_skills": 4000}
FIELDS = ("company", "job_title", "description", "key_skills")
FIELD_LABELS = {
    "company": "Company Name",
    "job_title": "Job Title",
    "description": "Job Description",
    "key_skills": "Key Skills",
}
_ALIASES = {
    "company": ("company name", "company", "organisation", "organization", "employer",
                "organisation name", "organization name", "employer name"),
    "job_title": ("job title", "designation", "position", "title", "role title", "job role",
                  "position title"),
    "description": ("job description", "description", "responsibilities", "jd",
                    "role description"),
    "key_skills": ("key skills", "skills", "required skills", "skills required",
                   "key skills required"),
}  # fmt: skip
_ALIAS_TO_FIELD = {alias: f for f, aliases in _ALIASES.items() for alias in aliases}
_LABEL_RE = re.compile(
    r"^\s*("
    + "|".join(sorted((re.escape(a) for a in _ALIAS_TO_FIELD), key=len, reverse=True))
    + r")\s*[:\-–—]\s*(.*)$",
    re.IGNORECASE,
)
_HEADING_RE = re.compile(
    r"^\s*(?:job\s+)?role\s*(?:no\.?|number|#)?\s*(\d{1,3})\s*[:.)\-–—]\s*(.+?)\s*$",
    re.IGNORECASE,
)
_ANALYSIS_RE = re.compile(
    r"^\s*top\s*(?:5|five)?\s*(skills|tools)\b\s*(?:\([^)]*\))?\s*[:\-–—]?\s*(.*)$",
    re.IGNORECASE,
)
_ANALYSIS_HEADER = {"top 5 skills": "skills", "top five skills": "skills", "top skills": "skills",
                    "top 5 tools": "tools", "top five tools": "tools", "top tools": "tools"}  # fmt: skip
_NUMBERED_RE = re.compile(r"^\s*(\d{1,2})\s*[.)]\s+(.+)$")
_ITEM_END_RE = re.compile(r"\s*(?::|\s[–—-]\s|\()")
MIN_TEXT_CHARS = 200
MAX_RECORDS_IN_REPORT = 200


@dataclass(frozen=True, slots=True)
class ValidationConfig:
    max_bytes: int
    max_pages: int
    min_records_per_role: int
    min_description_chars: int


@dataclass(slots=True)
class _Record:
    page: int
    source: str  # "table" | "kv" | "labelled"
    values: dict[str, str] = field(default_factory=dict)
    last_field: str | None = None

    def add(self, f: str, text: str) -> None:
        text = text.strip()
        current = self.values.get(f, "")
        self.values[f] = f"{current} {text}".strip() if current else text
        self.last_field = f


def _empty_analysis() -> dict[str, list[str]]:
    return {"skills": [], "tools": []}


@dataclass(slots=True)
class _Section:
    number: int
    title: str
    page: int
    records: list[_Record] = field(default_factory=list)
    analysis: dict[str, list[str]] = field(default_factory=lambda: _empty_analysis())
    analysis_seen: set[str] = field(default_factory=set)
    analysis_extra: dict[str, int] = field(default_factory=lambda: {"skills": 0, "tools": 0})


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def content_hash(company: str, job_title: str, description: str) -> str:
    """The duplicate-listing key, also stored in phase1_role_listings.content_hash."""
    joined = "|".join((normalise(company), normalise(job_title), normalise(description)))
    return hashlib.sha256(joined.encode()).hexdigest()


def _clean(cell: Any) -> str:
    return re.sub(r"\s+", " ", str(cell)).strip() if cell is not None else ""


def _parse_heading(text: str) -> tuple[int, str] | None:
    m = _HEADING_RE.match(text)
    if not m:
        return None
    title = re.sub(r"\s+", " ", m.group(2)).strip(" :-–—")
    if len(normalise(title)) < 2:
        return None
    return int(m.group(1)), title


def _item_name(text: str) -> str:
    text = text.replace("**", "").replace("__", "").strip()
    m = _ITEM_END_RE.search(text)
    if m and m.start() > 0:
        text = text[: m.start()]
    return text.strip(" .,;*•")


def _issue(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def _reject(errors: list[dict[str, Any]], page_count: int | None = None) -> dict[str, Any]:
    return {
        "validator_version": VALIDATOR_VERSION,
        "decision": "rejected",
        "page_count": page_count,
        "summary": {"roles_expected": ROLE_COUNT, "roles_found": 0, "records_complete": 0},
        "roles": [],
        "errors": errors,
        "warnings": [],
        "extraction": {},
    }


# --- extraction -----------------------------------------------------------------------------


def _extract(pdf: Any) -> tuple[list[tuple[int, float, str, Any]], int]:
    """Return a stream of ("line", text) / ("table", rows) items ordered by page and position,
    plus the number of text characters found."""
    stream: list[tuple[int, float, str, Any]] = []
    chars = 0
    for page_no, page in enumerate(pdf.pages, start=1):
        tables = page.find_tables()
        outside = page
        for table in tables:
            outside = outside.outside_bbox(table.bbox)
            rows = [[_clean(c) for c in row] for row in table.extract()]
            chars += sum(len(c) for row in rows for c in row)
            stream.append((page_no, float(table.bbox[1]), "table", rows))
        for line in outside.extract_text_lines(return_chars=False):
            text = _clean(line.get("text"))
            if text:
                chars += len(text)
                stream.append((page_no, float(line["top"]), "line", text))
    stream.sort(key=lambda item: (item[0], item[1]))
    return stream, chars


def _header_mapping(row: list[str]) -> dict[int, str]:
    mapping: dict[int, str] = {}
    for idx, cell in enumerate(row):
        f = _ALIAS_TO_FIELD.get(normalise(cell))
        if f and f not in mapping.values():
            mapping[idx] = f
    return mapping


def _analysis_mapping(row: list[str]) -> dict[int, str]:
    mapping: dict[int, str] = {}
    for idx, cell in enumerate(row):
        kind = _ANALYSIS_HEADER.get(normalise(cell))
        if kind and kind not in mapping.values():
            mapping[idx] = kind
    return mapping


def _open_pdf(data: bytes, config: ValidationConfig) -> tuple[Any, dict[str, Any] | None]:
    if not data.startswith(b"%PDF-"):
        return None, _reject([_issue("not_pdf", "The file is not a PDF document.")])
    if len(data) > config.max_bytes:
        mb = config.max_bytes // (1024 * 1024)
        return None, _reject([_issue("too_large", f"The PDF is larger than the {mb} MB limit.")])

    import pdfplumber  # imported lazily: heavy, only needed here
    from pdfminer.pdfdocument import PDFEncryptionError, PDFPasswordIncorrect

    encrypted = _issue("encrypted", "The PDF is password-protected. Upload it without a password.")
    try:
        return pdfplumber.open(io.BytesIO(data)), None
    except (PDFPasswordIncorrect, PDFEncryptionError):
        return None, _reject([encrypted])
    except Exception:
        if b"/Encrypt" in data:
            return None, _reject([encrypted])
        return None, _reject([_issue("malformed", _UNREADABLE)])


_UNREADABLE = (
    "The PDF could not be read. It may be damaged; export it again from Word and re-upload."
)


# --- validation -----------------------------------------------------------------------------


def validate_pdf(data: bytes, config: ValidationConfig) -> dict[str, Any]:
    """Validate the consolidated research PDF and, when it passes, return the extracted roles,
    listings and analysis under `extracted` (absent from rejected reports)."""
    pdf, rejected = _open_pdf(data, config)
    if rejected is not None:
        return rejected

    with pdf:
        try:
            page_count = len(pdf.pages)
        except Exception:
            return _reject([_issue("malformed", _UNREADABLE)])
        if page_count == 0:
            return _reject([_issue("malformed", "The PDF has no pages.")], 0)
        if page_count > config.max_pages:
            return _reject(
                [
                    _issue(
                        "too_many_pages",
                        f"The PDF has {page_count} pages; the limit is {config.max_pages}.",
                    )
                ],
                page_count,
            )
        try:
            stream, text_chars = _extract(pdf)
        except Exception:
            return _reject(
                [
                    _issue(
                        "malformed",
                        "The PDF content could not be extracted. Export it again from Word and re-upload.",
                    )
                ],
                page_count,
            )

    if text_chars < MIN_TEXT_CHARS:
        return _reject(
            [
                _issue(
                    "not_text_readable",
                    "No readable text was found. The PDF looks scanned or image-based. Upload a text-readable PDF (for example, export your Word document with File > Save as PDF).",
                )
            ],
            page_count,
        )
    return _validate_stream(stream, text_chars, page_count, config)


def _validate_stream(
    stream: list[tuple[int, float, str, Any]],
    text_chars: int,
    page_count: int,
    config: ValidationConfig,
) -> dict[str, Any]:
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    sections: dict[int, _Section] = {}
    title_owner: dict[str, int] = {}
    current: _Section | None = None
    outside_records = 0
    open_record: _Record | None = None
    table_mapping: dict[int, str] | None = None
    analysis_kind: str | None = None  # collecting a numbered "Top 5 …" list
    tables_seen = tables_used = 0

    def flush() -> None:
        nonlocal open_record
        if open_record is not None:
            add_record(open_record)
        open_record = None

    def add_record(rec: _Record) -> None:
        nonlocal outside_records
        if not any(rec.values.get(f) for f in FIELDS):
            return
        if current is None:
            outside_records += 1
        else:
            current.records.append(rec)

    def add_item(kind: str, raw: str, page: int) -> None:
        if current is None:
            warnings.append(
                _issue(
                    "analysis_outside_roles",
                    f"A top {kind} list on page {page} appears before the first role heading and was not counted.",
                    page=page,
                )
            )
            return
        name = _item_name(raw)
        if not name:
            return
        if len(name) > ITEM_NAME_MAX:
            errors.append(
                _issue(
                    "analysis_item_too_long",
                    f"Role {current.number} “{current.title}”: a top {kind[:-1]} name on page {page} is longer than {ITEM_NAME_MAX} characters. Put only the name before any explanation.",
                    role=current.number,
                )
            )
            return
        items = current.analysis[kind]
        if any(i.casefold() == name.casefold() for i in items):
            return  # the same item listed twice counts once
        if len(items) >= TOP_N:
            current.analysis_extra[kind] += 1
            return
        items.append(name)

    def start_section(number: int, title: str, page: int) -> None:
        nonlocal current, analysis_kind
        flush()
        analysis_kind = None
        if not 1 <= number <= ROLE_COUNT:
            errors.append(
                _issue(
                    "role_number_out_of_range",
                    f"The heading “Role {number}: {title}” (page {page}) is outside Role 1 to Role {ROLE_COUNT}. Number your roles 1 to {ROLE_COUNT}.",
                    page=page,
                )
            )
            current = None
            return
        if len(title) > ROLE_TITLE_MAX:
            errors.append(
                _issue(
                    "role_title_too_long",
                    f"The title of Role {number} (page {page}) is longer than {ROLE_TITLE_MAX} characters.",
                    role=number,
                )
            )
            title = title[:ROLE_TITLE_MAX]
        key = normalise(title)
        existing = sections.get(number)
        if existing is not None:
            if normalise(existing.title) == key:
                if current is not existing:
                    warnings.append(
                        _issue(
                            "role_repeated",
                            f"Role {number} “{existing.title}” appears as a heading more than once (page {page}). Its content is combined.",
                            role=number,
                        )
                    )
                current = existing
                return
            errors.append(
                _issue(
                    "duplicate_role_number",
                    f"Role {number} is used for two different roles: “{existing.title}” (page {existing.page}) and “{title}” (page {page}). Give each role its own number.",
                    role=number,
                )
            )
            current = None
            return
        owner = title_owner.get(key)
        if owner is not None:
            errors.append(
                _issue(
                    "duplicate_role_title",
                    f"“{title}” is listed as both Role {owner} and Role {number} (page {page}). Each of your {ROLE_COUNT} roles must be different.",
                    role=number,
                )
            )
            current = None
            return
        section = _Section(number=number, title=title, page=page)
        sections[number] = section
        title_owner[key] = number
        current = section

    for page, _top, kind, payload in stream:
        if kind == "line":
            text: str = payload
            heading = _parse_heading(text)
            if heading is not None:
                start_section(heading[0], heading[1], page)
                continue
            am = _ANALYSIS_RE.match(text)
            if am:
                flush()
                analysis_kind = am.group(1).lower()
                rest = am.group(2).strip()
                if rest:
                    for part in re.split(r"[,;]", rest):
                        add_item(analysis_kind, part, page)
                continue
            m = _LABEL_RE.match(text)
            if m:
                analysis_kind = None
                f = _ALIAS_TO_FIELD[normalise(m.group(1))]
                if open_record is None or f == "company" or f in open_record.values:
                    flush()
                    open_record = _Record(page=page, source="labelled")
                open_record.add(f, m.group(2))
                continue
            if analysis_kind is not None:
                nm = _NUMBERED_RE.match(text)
                if nm:
                    add_item(analysis_kind, nm.group(2), page)
                continue  # explanation text inside the analysis
            if (
                open_record is not None
                and open_record.source == "labelled"
                and open_record.last_field is not None
            ):
                open_record.add(open_record.last_field, text)  # continuation line
            continue

        rows: list[list[str]] = [r for r in payload if any(r)]
        tables_seen += 1
        if not rows:
            continue
        analysis_kind = None
        # A "field | value" record split across a page break continues in the next table.
        carry = open_record if open_record is not None and open_record.source == "kv" else None
        if open_record is not None and carry is None:
            flush()
        open_record = None
        amap = _analysis_mapping(rows[0])
        if amap:
            if carry is not None:
                add_record(carry)
            for r in rows[1:]:
                for col, akind in amap.items():
                    if col < len(r) and r[col]:
                        nm = _NUMBERED_RE.match(r[col])
                        add_item(akind, nm.group(2) if nm else r[col], page)
            tables_used += 1
            table_mapping = None
            continue
        mapping = _header_mapping(rows[0])
        if len(mapping) >= 2:
            table_mapping = mapping
            rows = rows[1:]
        elif table_mapping is None or len(rows[0]) <= max(table_mapping, default=-1):
            # Maybe a two-column "field | value" table.
            kv = [(_ALIAS_TO_FIELD.get(normalise(r[0])), r) for r in rows if len(r) >= 2]
            known = sum(1 for f, _ in kv if f)
            # A page break can split a "field | value" record so that a single row lands on one
            # page: either its first row ("Company Name") or a continuation (e.g. "Key Skills").
            if known >= 2 or known == len(rows) == len(kv) == 1:
                kv_rec: _Record | None = carry
                carry = None
                for kf, r in kv:
                    if kf is None:
                        continue
                    if kv_rec is None or kf == "company" or kf in kv_rec.values:
                        if kv_rec:
                            add_record(kv_rec)
                        kv_rec = _Record(page=page, source="kv")
                    kv_rec.add(kf, " ".join(c for c in r[1:] if c))
                open_record = kv_rec  # flushed by the next heading, table or label
                tables_used += 1
                continue
            table_mapping = None
        if carry is not None:
            add_record(carry)
        used = False
        ignored = 0
        for r in rows:
            non_empty = [c for c in r if c]
            if len(non_empty) == 1:  # a single-cell row naming a role acts as a heading
                heading = _parse_heading(non_empty[0])
                if heading is not None:
                    start_section(heading[0], heading[1], page)
                    continue
            if table_mapping is None:
                ignored += 1
                continue
            rec = _Record(page=page, source="table")
            for col, f in table_mapping.items():
                if col < len(r) and r[col]:
                    rec.add(f, r[col])
            add_record(rec)
            used = True
        if ignored:
            warnings.append(
                _issue(
                    "unrecognised_table",
                    f"A table on page {page} has no recognisable column headings (Company Name, Job Title, Job Description, Key Skills, or Top 5 Skills / Top 5 Tools) and was ignored.",
                    page=page,
                )
            )
        if used:
            tables_used += 1
    flush()

    if outside_records:
        warnings.append(
            _issue(
                "records_outside_roles",
                f"{outside_records} record(s) appear before the first role heading and were not counted. Put each record under its role heading.",
                count=outside_records,
            )
        )
    return _report(sections, errors, warnings, config, text_chars, page_count,
                   tables_seen, tables_used, outside_records)  # fmt: skip


def _report(
    sections: dict[int, _Section],
    errors: list[dict[str, Any]],
    warnings: list[dict[str, Any]],
    config: ValidationConfig,
    text_chars: int,
    page_count: int,
    tables_seen: int,
    tables_used: int,
    outside_records: int,
) -> dict[str, Any]:
    roles_report: list[dict[str, Any]] = []
    extracted_roles: list[dict[str, Any]] = []
    seen_global: dict[str, int] = {}
    total_complete = 0
    for number in range(1, ROLE_COUNT + 1):
        sec = sections.get(number)
        if sec is None:
            err = _issue(
                "role_missing",
                f"Role {number} was not found. Add a heading “Role {number}: <role title>” followed by its company listings and its Top 5 Skills and Top 5 Tools.",
                role=number,
            )
            errors.append(err)
            roles_report.append(
                {"sequence": number, "title": None, "found": False, "page": None,
                 "records_total": 0, "records_complete": 0, "records": [],
                 "skills": [], "tools": [], "passed": False, "issues": [err["message"]]}
            )  # fmt: skip
            continue
        label = f"Role {number} “{sec.title}”"
        role_issues = [e for e in errors if e.get("role") == number]
        seen_local: dict[str, int] = {}
        recs_out: list[dict[str, Any]] = []
        listings: list[dict[str, Any]] = []
        complete = 0
        if len(sec.records) > LISTINGS_PER_ROLE_MAX:
            err = _issue(
                "too_many_records",
                f"{label} has {len(sec.records)} listings; the limit is {LISTINGS_PER_ROLE_MAX} per role.",
                role=number,
            )
            errors.append(err)
            role_issues.append(err)
        for n, rec in enumerate(sec.records, start=1):
            values = {f: rec.values.get(f, "").strip() for f in FIELDS}
            missing = [f for f in FIELDS if not values[f]]
            desc = values["description"]
            short = bool(desc) and len(desc) < config.min_description_chars
            too_long = [f for f in FIELDS if len(values[f]) > FIELD_MAX[f]]
            if missing or short:
                parts = [FIELD_LABELS[f] for f in missing]
                if short:
                    parts.append(
                        f"a full Job Description (at least {config.min_description_chars} characters)"
                    )
                err = _issue(
                    "record_incomplete",
                    f"{label}, listing {n} (page {rec.page}) is missing: {', '.join(parts)}.",
                    role=number,
                    record=n,
                    missing=missing,
                    description_too_short=short,
                )
                errors.append(err)
                role_issues.append(err)
            if too_long:
                limits = ", ".join(
                    f"{FIELD_LABELS[f]} ({FIELD_MAX[f]} characters)" for f in too_long
                )
                err = _issue(
                    "record_field_too_long",
                    f"{label}, listing {n} (page {rec.page}) is too long: {limits}. Shorten it.",
                    role=number,
                    record=n,
                )
                errors.append(err)
                role_issues.append(err)
            key = content_hash(values["company"], values["job_title"], desc)
            duplicate = False
            if not missing:
                if key in seen_local:
                    duplicate = True
                    err = _issue(
                        "duplicate_record",
                        f"{label}, listing {n} (page {rec.page}) duplicates listing {seen_local[key]} (same company, job title and description). Remove one of them.",
                        role=number,
                        record=n,
                    )
                    errors.append(err)
                    role_issues.append(err)
                else:
                    seen_local[key] = n
                    if key in seen_global and seen_global[key] != number:
                        warnings.append(
                            _issue(
                                "duplicate_across_roles",
                                f"{label}, listing {n} also appears under Role {seen_global[key]}.",
                                role=number,
                                record=n,
                            )
                        )
                    seen_global.setdefault(key, number)
            is_complete = not missing and not short and not duplicate and not too_long
            complete += int(is_complete)
            if is_complete:
                listings.append(
                    {"company": values["company"], "job_title": values["job_title"],
                     "description": desc, "key_skills": values["key_skills"], "page": rec.page,
                     "content_hash": key}
                )  # fmt: skip
            if len(recs_out) < MAX_RECORDS_IN_REPORT:
                recs_out.append(
                    {
                        "record": n,
                        "page": rec.page,
                        "company": values["company"][:150],
                        "job_title": values["job_title"][:150],
                        "description_chars": len(desc),
                        "key_skills_present": bool(values["key_skills"]),
                        "missing": missing,
                        "complete": is_complete,
                        "duplicate": duplicate,
                    }
                )
        if complete < config.min_records_per_role:
            err = _issue(
                "role_insufficient_records",
                f"{label} needs at least {config.min_records_per_role} complete company listing(s) with Company Name, Job Title, Job Description and Key Skills; found {complete}.",
                role=number,
                found=complete,
                required=config.min_records_per_role,
            )
            errors.append(err)
            role_issues.append(err)
        for kind in ("skills", "tools"):
            found = sec.analysis[kind]
            if len(found) < TOP_N:
                what = "is missing" if not found else f"lists {len(found)} of {TOP_N}"
                err = _issue(
                    "analysis_incomplete",
                    f"{label}: the Top {TOP_N} {kind.capitalize()} analysis {what}. Add a “Top {TOP_N} {kind.capitalize()}” list with {TOP_N} different {kind} from your Master Prompt 2 analysis.",
                    role=number,
                    kind=kind[:-1],
                    found=len(found),
                )
                errors.append(err)
                role_issues.append(err)
            if sec.analysis_extra[kind]:
                warnings.append(
                    _issue(
                        "analysis_extra_items",
                        f"{label}: more than {TOP_N} {kind} are listed; the first {TOP_N} are used.",
                        role=number,
                    )
                )
        total_complete += complete
        roles_report.append(
            {
                "sequence": number,
                "title": sec.title,
                "found": True,
                "page": sec.page,
                "records_total": len(sec.records),
                "records_complete": complete,
                "records": recs_out,
                "skills": list(sec.analysis["skills"]),
                "tools": list(sec.analysis["tools"]),
                "passed": not role_issues,
                "issues": [i["message"] for i in role_issues],
            }
        )
        extracted_roles.append(
            {"sequence": number, "title": sec.title, "skills": list(sec.analysis["skills"]),
             "tools": list(sec.analysis["tools"]), "listings": listings}
        )  # fmt: skip

    approved = not errors
    report: dict[str, Any] = {
        "validator_version": VALIDATOR_VERSION,
        "decision": "approved" if approved else "rejected",
        "page_count": page_count,
        "summary": {
            "roles_expected": ROLE_COUNT,
            "roles_found": sum(1 for r in roles_report if r["found"]),
            "roles_passed": sum(1 for r in roles_report if r["passed"]),
            "records_total": sum(r["records_total"] for r in roles_report),
            "records_complete": total_complete,
            "roles_with_analysis": sum(
                1 for r in roles_report if len(r["skills"]) == TOP_N and len(r["tools"]) == TOP_N
            ),
            "min_records_per_role": config.min_records_per_role,
        },
        "roles": roles_report,
        "errors": errors,
        "warnings": warnings,
        "extraction": {
            "text_chars": text_chars,
            "tables_found": tables_seen,
            "tables_used": tables_used,
            "records_outside_roles": outside_records,
        },
    }
    if approved:
        report["extracted"] = {"roles": extracted_roles}
    return report
