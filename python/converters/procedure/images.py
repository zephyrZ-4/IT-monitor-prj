from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import PurePosixPath

from docx.document import Document as DocumentObject
from docx.oxml.ns import qn


@dataclass(frozen=True)
class ImageAssetSource:
    media_part: str
    source_name: str
    content_type: str
    data: bytes


@dataclass(frozen=True)
class ParagraphImage:
    media_part: str
    caption: str
    occurrence_index: int


@dataclass(frozen=True)
class ImageInventory:
    paragraph_images: dict[int, list[ParagraphImage]]
    assets: dict[str, ImageAssetSource]
    occurrence_count: int


def _has_seq_field(paragraph) -> bool:
    instructions = "".join(node.text or "" for node in paragraph._p.iter(qn("w:instrText")))
    return bool(re.search(r"\bSEQ\b", instructions, re.IGNORECASE))


def _caption_text(paragraph) -> str:
    text = paragraph.text.replace("\r", "").strip()
    if not text:
        return ""
    style = paragraph.style.name if paragraph.style else ""
    if style in {"题注", "Caption"} or "题注" in style or _has_seq_field(paragraph):
        return text
    if re.match(r"^图\s*\S+", text):
        return text
    return ""


def extract_image_inventory(document: DocumentObject) -> ImageInventory:
    paragraph_images: dict[int, list[ParagraphImage]] = {}
    assets: dict[str, ImageAssetSource] = {}
    occurrence = 0
    paragraphs = document.paragraphs

    for paragraph_index, paragraph in enumerate(paragraphs):
        caption = _caption_text(paragraphs[paragraph_index + 1]) if paragraph_index + 1 < len(paragraphs) else ""
        images: list[ParagraphImage] = []
        for node in paragraph._p.iter(qn("a:blip")):
            relationship_id = node.get(qn("r:embed"))
            if not relationship_id:
                continue
            relationship = document.part.rels.get(relationship_id)
            if relationship is None or relationship.is_external:
                continue
            part = relationship.target_part
            media_part = str(part.partname).lstrip("/")
            if not media_part.startswith("word/media/"):
                continue
            occurrence += 1
            source_name = PurePosixPath(media_part).name
            assets.setdefault(
                media_part,
                ImageAssetSource(media_part, source_name, part.content_type, part.blob),
            )
            images.append(ParagraphImage(media_part, caption, occurrence))
        if images:
            paragraph_images[paragraph_index] = images

    return ImageInventory(paragraph_images, assets, occurrence)


def extract_image_assets(document: DocumentObject) -> dict[str, ImageAssetSource]:
    """Return every internal image relationship, including images inside tables."""
    assets: dict[str, ImageAssetSource] = {}
    for relationship in document.part.rels.values():
        if relationship.is_external:
            continue
        part = relationship.target_part
        media_part = str(part.partname).lstrip("/")
        if not media_part.startswith("word/media/"):
            continue
        source_name = PurePosixPath(media_part).name
        assets.setdefault(media_part, ImageAssetSource(media_part, source_name, part.content_type, part.blob))
    return assets
