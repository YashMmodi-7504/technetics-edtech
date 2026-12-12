"""Content-based validation of Phase 2 evidence files (doc phase-2-implementation-plan.md §7.4).

The type is decided from the bytes, never from the browser's MIME header, and must agree with
the file extension. Nothing is executed, rendered or extracted: ZIP-based formats are checked
through their central directory only, notebooks are parsed as JSON, images are verified by
Pillow with a pixel limit, PDFs are opened (not rendered) by the PDF reader.
"""

from __future__ import annotations

import io
import json
import zipfile
from collections.abc import Callable
from dataclasses import dataclass

MB = 1024 * 1024
MAX_ZIP_ENTRIES = 10_000
MAX_ZIP_UNCOMPRESSED = 500 * MB
MAX_IMAGE_PIXELS = 50_000_000


@dataclass(frozen=True, slots=True)
class FileType:
    key: str
    extensions: tuple[str, ...]
    max_bytes: int
    serve_as: str  # Content-Type used when the file is downloaded
    inline: bool = False  # images may be shown in the page


TYPES: dict[str, FileType] = {
    t.key: t
    for t in (
        FileType("pdf", (".pdf",), 25 * MB, "application/pdf"),
        FileType("png", (".png",), 10 * MB, "image/png", inline=True),
        FileType("jpeg", (".jpg", ".jpeg"), 10 * MB, "image/jpeg", inline=True),
        FileType("webp", (".webp",), 10 * MB, "image/webp", inline=True),
        FileType("csv", (".csv",), 25 * MB, "application/octet-stream"),
        FileType("xlsx", (".xlsx",), 25 * MB, "application/octet-stream"),
        FileType("docx", (".docx",), 25 * MB, "application/octet-stream"),
        FileType("pptx", (".pptx",), 25 * MB, "application/octet-stream"),
        FileType("pbix", (".pbix",), 50 * MB, "application/octet-stream"),
        FileType("ipynb", (".ipynb",), 10 * MB, "application/octet-stream"),
    )
}
BY_EXTENSION = {ext: t for t in TYPES.values() for ext in t.extensions}
ALLOWED_EXTENSIONS = tuple(sorted(BY_EXTENSION))
LARGEST = max(t.max_bytes for t in TYPES.values())


class InspectionError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def file_type_for(name: str) -> FileType:
    lower = name.lower()
    for ext, t in BY_EXTENSION.items():
        if lower.endswith(ext):
            return t
    raise InspectionError(
        "file_type_not_allowed",
        "This file type is not allowed. Use PDF, PNG, JPEG, WebP, CSV, XLSX, DOCX, PPTX, PBIX "
        "or IPYNB.",
    )


def inspect(name: str, data: bytes) -> FileType:
    """Return the verified file type, or raise InspectionError."""
    expected = file_type_for(name)
    if not data:
        raise InspectionError("empty_file", "The file is empty.")
    if len(data) > expected.max_bytes:
        raise InspectionError(
            "file_too_large",
            f"{expected.key.upper()} files can be at most {expected.max_bytes // MB} MB.",
        )
    _CHECKS[expected.key](data)
    return expected


def _mismatch(kind: str) -> InspectionError:
    return InspectionError(
        "file_content_mismatch",
        f"The file's content is not a valid {kind}. Check the file and its extension.",
    )


def _check_pdf(data: bytes) -> None:
    if not data.startswith(b"%PDF-"):
        raise _mismatch("PDF")
    import pdfplumber  # lazily: only needed here

    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            if len(pdf.pages) == 0:
                raise _mismatch("PDF")
    except InspectionError:
        raise
    except Exception as exc:
        raise _mismatch("PDF") from exc


_IMAGE_MAGIC = {
    "png": lambda d: d.startswith(b"\x89PNG\r\n\x1a\n"),
    "jpeg": lambda d: d.startswith(b"\xff\xd8\xff"),
    "webp": lambda d: d[:4] == b"RIFF" and d[8:12] == b"WEBP",
}
_PIL_FORMAT = {"png": "PNG", "jpeg": "JPEG", "webp": "WEBP"}


def _image_check(key: str) -> Callable[[bytes], None]:
    def check(data: bytes) -> None:
        if not _IMAGE_MAGIC[key](data):
            raise _mismatch(f"{key.upper()} image")
        from PIL import Image

        Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
        try:
            with Image.open(io.BytesIO(data)) as img:
                if img.format != _PIL_FORMAT[key]:
                    raise _mismatch(f"{key.upper()} image")
                width, height = img.size
                if width * height > MAX_IMAGE_PIXELS:
                    raise InspectionError("image_too_large", "The image has too many pixels.")
                img.verify()
        except InspectionError:
            raise
        except Image.DecompressionBombError as exc:
            raise InspectionError("image_too_large", "The image has too many pixels.") from exc
        except Exception as exc:
            raise _mismatch(f"{key.upper()} image") from exc

    return check


def _check_csv(data: bytes) -> None:
    if b"\x00" in data:
        raise _mismatch("CSV text file")
    try:
        data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise InspectionError(
            "file_content_mismatch", "CSV files must be UTF-8 text. Save it as CSV UTF-8."
        ) from exc


def _zip_names(data: bytes, kind: str) -> set[str]:
    """Read only the central directory (no extraction) and bound its size."""
    if not data.startswith(b"PK\x03\x04"):
        raise _mismatch(kind)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
    except (zipfile.BadZipFile, ValueError, OSError) as exc:
        raise _mismatch(kind) from exc
    if len(infos) > MAX_ZIP_ENTRIES or sum(i.file_size for i in infos) > MAX_ZIP_UNCOMPRESSED:
        raise InspectionError(
            "file_content_mismatch", f"The {kind} file is too large or has too many parts."
        )
    names = {i.filename for i in infos}
    if any(n.lower().endswith("vbaproject.bin") for n in names):
        raise InspectionError(
            "macros_not_allowed",
            "Macro-enabled files are not allowed. Save the file without macros and upload again.",
        )
    return names


def _office_check(kind: str, part: str) -> Callable[[bytes], None]:
    def check(data: bytes) -> None:
        names = _zip_names(data, kind)
        if "[Content_Types].xml" not in names or not any(n.startswith(part) for n in names):
            raise _mismatch(kind)

    return check


def _check_pbix(data: bytes) -> None:
    names = _zip_names(data, "Power BI (PBIX)")
    if not (
        {"Report/Layout", "DataModel"} & names or any(n.startswith("DataMashup") for n in names)
    ):
        raise _mismatch("Power BI (PBIX)")


def _check_ipynb(data: bytes) -> None:
    try:
        doc = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise _mismatch("Jupyter notebook") from exc
    if not (
        isinstance(doc, dict)
        and isinstance(doc.get("cells"), list)
        and isinstance(doc.get("nbformat"), int)
    ):
        raise _mismatch("Jupyter notebook")


_CHECKS: dict[str, Callable[[bytes], None]] = {
    "pdf": _check_pdf,
    "png": _image_check("png"),
    "jpeg": _image_check("jpeg"),
    "webp": _image_check("webp"),
    "csv": _check_csv,
    "xlsx": _office_check("Excel (XLSX)", "xl/"),
    "docx": _office_check("Word (DOCX)", "word/"),
    "pptx": _office_check("PowerPoint (PPTX)", "ppt/"),
    "pbix": _check_pbix,
    "ipynb": _check_ipynb,
}
