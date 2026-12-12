"""Phase 2 evidence: content-based file validation (app/engines/file_inspection.py)."""

import pytest

from app.engines import file_inspection as fi
from tests import evidence_factory as ef


@pytest.mark.parametrize("key", sorted(ef.SAMPLES))
def test_every_allowed_type_is_accepted(key: str) -> None:
    name, data = ef.SAMPLES[key]
    assert fi.inspect(name, data).key == key


def test_extension_check_is_case_insensitive() -> None:
    assert fi.inspect("REPORT.PDF", ef.pdf()).key == "pdf"
    assert fi.inspect("photo.JPEG", ef.image("JPEG")).key == "jpeg"


@pytest.mark.parametrize(
    "name", ["tool.exe", "page.html", "logo.svg", "archive.zip", "macro.xlsm", "noext"]
)
def test_disallowed_extensions_are_refused(name: str) -> None:
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect(name, b"anything")
    assert exc.value.code == "file_type_not_allowed"


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("dashboard.jpg", ef.image("PNG")),  # PNG content with a JPEG name
        ("screen.png", ef.image("JPEG")),
        ("report.pdf", b"PK\x03\x04 not a pdf"),
        ("report.pdf", b"%PDF-1.7\nbroken\n"),
        ("data.csv", b"a,b\n\x00\x01"),
        ("data.csv", b"\xff\xfe\x00latin-or-utf16"),
        ("model.xlsx", ef.docx()),  # a Word file renamed .xlsx
        ("deck.pptx", b"PK\x03\x04garbage"),
        ("sales.pbix", ef.docx()),
        ("analysis.ipynb", b'{"cells": "not a list", "nbformat": 4}'),
        ("analysis.ipynb", b"print('hello')"),
        ("dashboard.png", b"\x89PNG\r\n\x1a\ntruncated"),
    ],
)
def test_content_that_does_not_match_the_extension_is_refused(name: str, data: bytes) -> None:
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect(name, data)
    assert exc.value.code == "file_content_mismatch"


def test_macro_enabled_office_files_are_refused() -> None:
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect("model.xlsx", ef.xlsx(macro=True))
    assert exc.value.code == "macros_not_allowed"


def test_empty_and_oversized_files_are_refused() -> None:
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect("report.pdf", b"")
    assert exc.value.code == "empty_file"
    big = b"%PDF-" + b"0" * (25 * fi.MB)
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect("report.pdf", big)
    assert exc.value.code == "file_too_large"


def test_zip_central_directory_is_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fi, "MAX_ZIP_ENTRIES", 2)
    with pytest.raises(fi.InspectionError):
        fi.inspect("sales.pbix", ef.pbix())  # 4 entries
    monkeypatch.setattr(fi, "MAX_ZIP_ENTRIES", 10_000)
    monkeypatch.setattr(fi, "MAX_ZIP_UNCOMPRESSED", 10)
    with pytest.raises(fi.InspectionError):
        fi.inspect("model.xlsx", ef.xlsx())


def test_image_pixel_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(fi, "MAX_IMAGE_PIXELS", 100)
    with pytest.raises(fi.InspectionError) as exc:
        fi.inspect("dashboard.png", ef.image("PNG", (64, 48)))
    assert exc.value.code == "image_too_large"


def test_only_images_are_served_inline() -> None:
    inline = {k for k, t in fi.TYPES.items() if t.inline}
    assert inline == {"png", "jpeg", "webp"}
    assert fi.TYPES["ipynb"].serve_as == "application/octet-stream"
