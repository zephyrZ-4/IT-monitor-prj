from __future__ import annotations

import io
import zipfile
from pathlib import Path

from docx import Document


MACRO_CONTENT_TYPE = "application/vnd.ms-word.document.macroEnabled.main+xml"
DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"


def open_word_document(path: Path):
    """Open DOCX or DOCM without executing or preserving VBA code."""
    if path.suffix.lower() != ".docm":
        return Document(path)

    source = io.BytesIO()
    with zipfile.ZipFile(path) as incoming, zipfile.ZipFile(source, "w", zipfile.ZIP_DEFLATED) as outgoing:
        for item in incoming.infolist():
            data = incoming.read(item.filename)
            if item.filename == "[Content_Types].xml":
                data = data.replace(MACRO_CONTENT_TYPE.encode(), DOCX_CONTENT_TYPE.encode())
            outgoing.writestr(item, data)
    source.seek(0)
    return Document(source)
