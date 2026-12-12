"""Minimal, valid sample files of every allowed Phase 2 evidence type (generated, synthetic)."""

from __future__ import annotations

import io
import json
import zipfile

from fpdf import FPDF
from PIL import Image


def pdf() -> bytes:
    doc = FPDF()
    doc.add_page()
    doc.set_font("Helvetica", size=12)
    doc.cell(0, 10, "Synthetic project report used only in automated tests.")
    return bytes(doc.output())


def image(fmt: str = "PNG", size: tuple[int, int] = (64, 48)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, (30, 120, 220)).save(buf, format=fmt)
    return buf.getvalue()


def csv() -> bytes:
    return b"region,revenue\nNorth,1200\nSouth,980\n"


def zip_parts(parts: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, content in parts.items():
            zf.writestr(name, content)
    return buf.getvalue()


CT = b'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'


def xlsx(macro: bool = False) -> bytes:
    parts = {"[Content_Types].xml": CT, "xl/workbook.xml": b"<workbook/>"}
    if macro:
        parts["xl/vbaProject.bin"] = b"\x00macro"
    return zip_parts(parts)


def docx() -> bytes:
    return zip_parts({"[Content_Types].xml": CT, "word/document.xml": b"<document/>"})


def pptx() -> bytes:
    return zip_parts({"[Content_Types].xml": CT, "ppt/presentation.xml": b"<presentation/>"})


def pbix() -> bytes:
    return zip_parts(
        {
            "[Content_Types].xml": CT,
            "Report/Layout": b"{}",
            "DataModel": b"\x00\x01",
            "Version": b"1",
        }
    )


def ipynb() -> bytes:
    return json.dumps(
        {"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": [
            {"cell_type": "markdown", "metadata": {}, "source": ["# Synthetic notebook"]}
        ]}
    ).encode()  # fmt: skip


SAMPLES: dict[str, tuple[str, bytes]] = {
    "pdf": ("report.pdf", pdf()),
    "png": ("dashboard.png", image("PNG")),
    "jpeg": ("screen.jpg", image("JPEG")),
    "webp": ("app.webp", image("WEBP")),
    "csv": ("data.csv", csv()),
    "xlsx": ("model.xlsx", xlsx()),
    "docx": ("notes.docx", docx()),
    "pptx": ("deck.pptx", pptx()),
    "pbix": ("sales.pbix", pbix()),
    "ipynb": ("analysis.ipynb", ipynb()),
}
