from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from docx.document import Document as DocumentObject
from docx.text.paragraph import Paragraph


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
NS = {"w": W_NS}
W_VAL = f"{{{W_NS}}}val"


@dataclass(frozen=True)
class NumberToken:
    num_id: int
    level: int
    number_format: str
    label: str


def _letters(value: int) -> str:
    result = ""
    while value > 0:
        value, remainder = divmod(value - 1, 26)
        result = chr(97 + remainder) + result
    return result


def _roman(value: int) -> str:
    pairs = ((1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i"))
    result = ""
    for number, glyph in pairs:
        while value >= number:
            result += glyph
            value -= number
    return result


def _format_number(value: int, number_format: str) -> str:
    if number_format in {"lowerLetter", "upperLetter"}:
        output = _letters(value)
        return output.upper() if number_format == "upperLetter" else output
    if number_format in {"lowerRoman", "upperRoman"}:
        output = _roman(value)
        return output.upper() if number_format == "upperRoman" else output
    return str(value)


class NumberingResolver:
    def __init__(self, document: DocumentObject):
        self.num_to_abstract: dict[int, int] = {}
        self.levels: dict[tuple[int, int], dict[str, Any]] = {}
        self.counters: dict[int, list[int]] = {}
        self._load(document)

    def _load(self, document: DocumentObject) -> None:
        try:
            root = document.part.numbering_part.element
        except (AttributeError, KeyError):
            return

        for abstract in root.findall(f"{{{W_NS}}}abstractNum"):
            abstract_id = int(abstract.get(f"{{{W_NS}}}abstractNumId"))
            for level in abstract.findall(f"{{{W_NS}}}lvl"):
                level_index = int(level.get(f"{{{W_NS}}}ilvl"))
                start_nodes = level.findall(f"{{{W_NS}}}start")
                format_nodes = level.findall(f"{{{W_NS}}}numFmt")
                text_nodes = level.findall(f"{{{W_NS}}}lvlText")
                self.levels[(abstract_id, level_index)] = {
                    "start": int(start_nodes[0].get(W_VAL)) if start_nodes else 1,
                    "format": format_nodes[0].get(W_VAL) if format_nodes else "decimal",
                    "text": text_nodes[0].get(W_VAL) if text_nodes else f"%{level_index + 1}.",
                }

        for num in root.findall(f"{{{W_NS}}}num"):
            num_id = int(num.get(f"{{{W_NS}}}numId"))
            abstract_nodes = num.findall(f"{{{W_NS}}}abstractNumId")
            if abstract_nodes:
                self.num_to_abstract[num_id] = int(abstract_nodes[0].get(W_VAL))

    @staticmethod
    def _num_properties(paragraph: Paragraph) -> tuple[int, int] | None:
        candidates = []
        if paragraph._p.pPr is not None:
            candidates.append(paragraph._p.pPr)
        if paragraph.style is not None and paragraph.style.element.pPr is not None:
            candidates.append(paragraph.style.element.pPr)
        for properties in candidates:
            num_pr = properties.numPr
            if num_pr is None or num_pr.numId is None:
                continue
            num_id = int(num_pr.numId.val)
            level = int(num_pr.ilvl.val) if num_pr.ilvl is not None else 0
            return num_id, level
        return None

    def next(self, paragraph: Paragraph) -> NumberToken | None:
        properties = self._num_properties(paragraph)
        if properties is None:
            return None
        num_id, level = properties
        abstract_id = self.num_to_abstract.get(num_id)
        if abstract_id is None:
            return None

        counters = self.counters.setdefault(num_id, [0] * 9)
        level_info = self.levels.get((abstract_id, level), {"start": 1, "format": "decimal", "text": f"%{level + 1}."})
        if counters[level] == 0:
            counters[level] = int(level_info["start"])
        else:
            counters[level] += 1
        for deeper in range(level + 1, len(counters)):
            counters[deeper] = 0

        pattern = str(level_info["text"])
        for reference in range(1, 10):
            value = counters[reference - 1]
            referenced_info = self.levels.get((abstract_id, reference - 1), {"format": "decimal", "start": 1})
            if value == 0:
                value = int(referenced_info.get("start", 1))
            pattern = pattern.replace(f"%{reference}", _format_number(value, str(referenced_info.get("format", "decimal"))))
        return NumberToken(num_id=num_id, level=level, number_format=str(level_info["format"]), label=pattern)


def paragraph_number_tokens(document: DocumentObject) -> list[NumberToken | None]:
    resolver = NumberingResolver(document)
    return [resolver.next(paragraph) for paragraph in document.paragraphs]


def clean_number_label(label: str) -> str:
    return re.sub(r"[\s.、()（）:：]+$", "", label.strip())
