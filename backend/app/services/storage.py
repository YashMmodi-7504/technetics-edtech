"""Local file storage for uploads (Phase 1 PDFs, Phase 2 evidence).

Files live under `settings.upload_dir` (outside the web root) at server-generated keys; user
file names are never used in paths. Writes are atomic (temp file + rename).
"""

import os
from collections.abc import Callable
from pathlib import Path

from fastapi import UploadFile

from app.core.config import Settings
from app.core.errors import NotFoundError

CHUNK = 1024 * 1024


def resolve(settings: Settings, storage_key: str) -> Path:
    root = settings.upload_dir.resolve()
    path = (root / storage_key).resolve()
    if root not in path.parents:  # defence in depth; keys are always server-generated
        raise NotFoundError("File not found.")
    return path


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def remove(path: Path) -> None:
    path.unlink(missing_ok=True)


async def read_capped(
    file: UploadFile, max_bytes: int, on_too_large: Callable[[], Exception]
) -> bytes:
    """Read an upload in chunks, raising `on_too_large()` as soon as it exceeds `max_bytes`
    (the whole file is never buffered beyond the cap)."""
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(CHUNK):
        total += len(chunk)
        if total > max_bytes:
            raise on_too_large()
        chunks.append(chunk)
    return b"".join(chunks)
