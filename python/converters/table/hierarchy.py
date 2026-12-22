from __future__ import annotations

import re
from dataclasses import dataclass, field

from docx.oxml.ns import qn


# Require punctuation/whitespace after a number: do not interpret 3.3V as a heading.
NUMBER = re.compile(r"^\s*(\d+(?:[.．]\d+)*)(?:[、)）]|[.．](?!\d)|\s+)\s*(.*)$")
PAREN_LETTER = re.compile(r"^\s*[（(]([a-zA-Z])[)）]\s*(.*)$")
ROMAN = re.compile(r"^\s*([ivxlcdm]+)(?:[、)）.．]|\s+)\s*(.*)$", re.IGNORECASE)
LETTER = re.compile(r"^\s*([a-zA-Z])(?:[、)）.．]|\s+)\s*(.*)$")
STANDARD_TYPES = ["decimal", "lowerLetter", "lowerRoman", "upperLetter", "parenLowerLetter"]


def _manual_marker(text):
    """Return (depth, body, type) for visible list markers typed into Word."""
    match = PAREN_LETTER.match(text)
    if match:
        return 5, match.group(2), "parenLowerLetter" if match.group(1).islower() else "nonstandard"
    match = NUMBER.match(text)
    if match:
        depth = len(match.group(1).replace("．", ".").split("."))
        return depth, match.group(2), "decimal" if depth == 1 else "dottedDecimal"
    match = ROMAN.match(text)
    if match and match.group(1).islower():
        return 3, match.group(2), "lowerRoman"
    match = LETTER.match(text)
    if match:
        return (2, match.group(2), "lowerLetter") if match.group(1).islower() else (4, match.group(2), "upperLetter")
    return None


def automatic_marker_kind(paragraph):
    """Read the visible numbering type from Word numbering definitions."""
    style = paragraph.style
    properties = [paragraph._p.pPr]
    seen = set()
    while style is not None and style.style_id not in seen:
        seen.add(style.style_id)
        properties.append(style.element.pPr)
        style = style.base_style
    num_id = level = None
    for prop in properties:
        if prop is None:
            continue
        num = prop.find(qn("w:numPr"))
        if num is None:
            continue
        node = num.find(qn("w:numId"))
        if node is not None and num_id is None:
            num_id = int(node.get(qn("w:val")))
        node = num.find(qn("w:ilvl"))
        if node is not None and level is None:
            level = int(node.get(qn("w:val")))
    if num_id in (None, 0):
        return None
    level = level or 0
    numbering = paragraph.part.numbering_part.element
    num = next((node for node in numbering.findall(qn("w:num")) if node.get(qn("w:numId")) == str(num_id)), None)
    if num is None:
        return None
    abstract_id = num.find(qn("w:abstractNumId")).get(qn("w:val"))
    abstract = next((node for node in numbering.findall(qn("w:abstractNum")) if node.get(qn("w:abstractNumId")) == abstract_id), None)
    if abstract is None:
        return None
    lvl = next((node for node in abstract.findall(qn("w:lvl")) if int(node.get(qn("w:ilvl"))) == level), None)
    if lvl is None:
        return None
    fmt_node = lvl.find(qn("w:numFmt"))
    fmt = fmt_node.get(qn("w:val")) if fmt_node is not None else ""
    text_node = lvl.find(qn("w:lvlText"))
    template = text_node.get(qn("w:val")) if text_node is not None else ""
    compact_template = re.sub(r"\s+", "", template)
    if fmt == "lowerLetter" and (
        (compact_template.startswith("(") and compact_template.endswith(")"))
        or (compact_template.startswith("（") and compact_template.endswith("）"))
    ):
        return "parenLowerLetter"
    return fmt or None


def _alpha(value, uppercase=False):
    result = ""
    while value > 0:
        value, remainder = divmod(value - 1, 26)
        result = chr((65 if uppercase else 97) + remainder) + result
    return result


def _roman(value):
    pairs = [(1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"),
             (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"),
             (5, "v"), (4, "iv"), (1, "i")]
    result = ""
    for number, token in pairs:
        while value >= number:
            result += token
            value -= number
    return result


def _label(depth, value):
    if depth == 1:
        return f"{value})"
    if depth == 2:
        return f"{_alpha(value)})"
    if depth == 3:
        return f"{_roman(value)})"
    if depth == 4:
        return f"{_alpha(value, uppercase=True)})"
    if depth == 5:
        return f"({_alpha(value)})"
    # Keep deeper, uncommon levels deterministic instead of losing content.
    return f"({value})"


def paragraph_outline(paragraph):
    """Read direct formatting and inherited paragraph styles."""
    properties = []
    if paragraph._p.pPr is not None:
        properties.append(paragraph._p.pPr)
    style = paragraph.style
    seen = set()
    while style is not None and style.style_id not in seen:
        seen.add(style.style_id)
        if style.element.pPr is not None:
            properties.append(style.element.pPr)
        style = style.base_style
    num_id = level = heading = None
    for prop in properties:
        num = prop.find(qn("w:numPr"))
        if num is not None:
            node = num.find(qn("w:numId"))
            if node is not None and num_id is None:
                num_id = int(node.get(qn("w:val")))
            node = num.find(qn("w:ilvl"))
            if node is not None and level is None:
                level = int(node.get(qn("w:val")))
        node = prop.find(qn("w:outlineLvl"))
        if node is not None and heading is None:
            value = int(node.get(qn("w:val")))
            if value < 9:
                heading = value
    if num_id not in (None, 0):
        return level or 0, False
    return heading, heading is not None


@dataclass
class StepBlock:
    key: tuple[int, ...] | None
    entries: list = field(default_factory=list)

    @property
    def text(self):
        return "\n".join(text for _, text in self.entries if text)


def group_items(items, warning_sink=None, context="", *, parent_entries=None, omit_parent_level=False):
    """Group descendants and normalize all visible numbering by hierarchy."""
    texts = [item for item in items if item.text]
    structured = any(item.number is not None or item.level is not None or _manual_marker(item.text) for item in texts)
    if not structured and parent_entries is None:
        blocks = []
        for item in items:
            if item.text:
                blocks.append(StepBlock(None, [(item, item.text)]))
            elif blocks:
                blocks[-1].entries.append((item, ""))
        return blocks

    levels = [item.level for item in texts if item.level is not None]
    base_level = min(levels) if levels else 0
    counters = [1] if parent_entries is not None else []
    type_stack = STANDARD_TYPES[:1] if parent_entries is not None else []
    blocks = [StepBlock((1,), list(parent_entries))] if parent_entries is not None else []
    first_depth = 2 if parent_entries is not None else 1
    active_heading_depth = None
    for item in items:
        if not item.text:
            if blocks:
                blocks[-1].entries.append((item, ""))
            continue
        if item.number is not None:
            depth = len(item.number)
            marker = _manual_marker(item.text)
            body = marker[1] if marker else item.text
            active_heading_depth = depth if item.is_heading else None
        else:
            marker = _manual_marker(item.text)
            if marker:
                depth, body, _ = marker
                active_heading_depth = depth if item.is_heading else None
            elif item.level is not None:
                depth = item.level - base_level + first_depth
                body = item.text
                active_heading_depth = depth if item.is_heading else None
            elif active_heading_depth is not None:
                depth = active_heading_depth + 1
                body = item.text
            else:
                # Unnumbered continuation belongs to the previous numbered item.
                if blocks:
                    blocks[-1].entries.append((item, item.text))
                    continue
                depth = 1
                body = item.text
        kind = marker[2] if marker else getattr(item, "marker_kind", None)
        if kind in STANDARD_TYPES:
            detected_depth = depth
            target_depth = STANDARD_TYPES.index(kind) + 1
            if kind in type_stack:
                target_depth = type_stack.index(kind) + 1
                if detected_depth > target_depth:
                    if warning_sink is not None:
                        warning_sink.append((
                            f"{context}中的编号类型与 Word 层级不一致，已保留有效层级并转换为标准编号。",
                            item.text,
                        ))
                    target_depth = detected_depth
                    type_stack = STANDARD_TYPES[:max(1, min(target_depth, len(STANDARD_TYPES)))]
                else:
                    type_stack = type_stack[:target_depth]
            elif target_depth == len(type_stack) + 1:
                type_stack.append(kind)
            else:
                if warning_sink is not None:
                    warning_sink.append((
                        f"{context}中的编号类型未按 1)→a)→i)→A)→(a) 逐级出现，已按类型栈继续转换。",
                        item.text,
                    ))
                type_stack = STANDARD_TYPES[:target_depth]
            depth = target_depth
        elif kind:
            if warning_sink is not None:
                warning_sink.append((
                    f"{context}中存在非标准编号格式，已根据层级和顺序转换为标准编号。",
                    item.text,
                ))
            type_stack = STANDARD_TYPES[:max(1, min(depth, len(STANDARD_TYPES)))]
        depth = max(first_depth, depth)
        counters = counters[:depth]
        if len(counters) < depth:
            if not counters and depth == 1 and item.number is not None:
                counters.append(item.number[0])
            else:
                counters.extend([1] * (depth - len(counters)))
        else:
            counters[-1] += 1
        if (
            warning_sink is not None
            and kind in STANDARD_TYPES
            and item.number is not None
            # WPS may reuse one numId for visually independent sublists. Its
            # stored counter can then continue while the UI correctly shows a
            # restarted list. Only visible, manually typed decimal markers are
            # reliable enough to report as an actual discontinuity.
            and getattr(item, "number_is_explicit", False)
            and item.number[-1] != counters[-1]
        ):
            warning_sink.append((
                f"{context}中的同级编号未连续，已按文档顺序续排为 {_label(depth, counters[-1])}。",
                item.text,
            ))
        root = (counters[0],)
        if not blocks or blocks[-1].key != root:
            blocks.append(StepBlock(root))
        render_depth = depth - 1 if omit_parent_level and parent_entries is not None else depth
        rendered = "  " * (render_depth - 1) + _label(render_depth, counters[-1]) + " " + body
        blocks[-1].entries.append((item, rendered))
    return blocks

def automatic_number(paragraph, counters):
    """Recover Word list numbers, including explicit start overrides."""
    style = paragraph.style
    properties = [paragraph._p.pPr]
    seen = set()
    while style is not None and style.style_id not in seen:
        seen.add(style.style_id)
        properties.append(style.element.pPr)
        style = style.base_style
    num_id = None
    level = None
    for prop in properties:
        if prop is None:
            continue
        num = prop.find(qn("w:numPr"))
        if num is None:
            continue
        node = num.find(qn("w:numId"))
        if node is not None and num_id is None:
            num_id = int(node.get(qn("w:val")))
        node = num.find(qn("w:ilvl"))
        if node is not None and level is None:
            level = int(node.get(qn("w:val")))
    if num_id in (None, 0):
        return None
    level = level or 0
    numbering = paragraph.part.numbering_part.element
    nums = [n for n in numbering.findall(qn("w:num")) if n.get(qn("w:numId")) == str(num_id)]
    if not nums:
        return None
    num = nums[0]
    abstract_id = num.find(qn("w:abstractNumId")).get(qn("w:val"))
    abstract = next((n for n in numbering.findall(qn("w:abstractNum")) if n.get(qn("w:abstractNumId")) == abstract_id), None)
    if abstract is None:
        return None
    starts = {}
    formats = {}
    for lvl in abstract.findall(qn("w:lvl")):
        depth = int(lvl.get(qn("w:ilvl")))
        start = lvl.find(qn("w:start"))
        fmt = lvl.find(qn("w:numFmt"))
        starts[depth] = int(start.get(qn("w:val"))) if start is not None else 1
        formats[depth] = fmt.get(qn("w:val")) if fmt is not None else "decimal"
    for override in num.findall(qn("w:lvlOverride")):
        start = override.find(qn("w:startOverride"))
        if start is not None:
            starts[int(override.get(qn("w:ilvl")))] = int(start.get(qn("w:val")))
    if formats.get(level) == "bullet":
        return None
    state = counters.setdefault(num_id, {})
    state[level] = state.get(level, starts.get(level, 1) - 1) + 1
    for depth in list(state):
        if depth > level:
            del state[depth]
    return tuple(state.get(depth, starts.get(depth, 1)) for depth in range(level + 1))

def stitch_independent_lists(paragraphs, items):
    """Recover indented decimal/letter/roman sublists stored as separate level-0 lists.

    True multilevel paths remain authoritative. Only join conventional format
    transitions with indentation evidence and a preceding parent.
    """
    stack = []
    for paragraph, item in zip(paragraphs, items):
        if item.number is None or len(item.number) != 1:
            stack.clear()
            continue
        prop = paragraph._p.pPr
        numpr = prop.find(qn("w:numPr")) if prop is not None else None
        if numpr is None or numpr.find(qn("w:numId")) is None:
            stack.clear()
            continue
        nid = numpr.find(qn("w:numId")).get(qn("w:val"))
        numbering = paragraph.part.numbering_part.element
        num = next((n for n in numbering.findall(qn("w:num")) if n.get(qn("w:numId")) == nid), None)
        if num is None:
            stack.clear()
            continue
        aid = num.find(qn("w:abstractNumId")).get(qn("w:val"))
        abstract = next((n for n in numbering.findall(qn("w:abstractNum")) if n.get(qn("w:abstractNumId")) == aid), None)
        lvl = abstract.find(qn("w:lvl")) if abstract is not None else None
        if lvl is None:
            stack.clear()
            continue
        fmt_node = lvl.find(qn("w:numFmt"))
        fmt = fmt_node.get(qn("w:val")) if fmt_node is not None else ""
        family = {"decimal": "decimal", "lowerLetter": "letter", "upperLetter": "letter",
                  "lowerRoman": "roman", "upperRoman": "roman"}.get(fmt)
        if family is None:
            stack.clear()
            continue
        inherited = lvl.find(qn("w:pPr"))
        ind = inherited.find(qn("w:ind")) if inherited is not None else None
        left = int(ind.get(qn("w:left"), "0")) if ind is not None else 0
        direct = prop.find(qn("w:ind"))
        chars = 0
        if direct is not None:
            left = int(direct.get(qn("w:left"), str(left)))
            left += int(direct.get(qn("w:firstLine"), "0"))
            chars = int(direct.get(qn("w:leftChars"), "0"))
        existing = next((i for i, entry in enumerate(stack) if entry[0] == nid), None)
        if existing is not None:
            prefix = stack[existing][3][:-1]
            stack = stack[:existing]
        elif stack and (stack[-1][1], family) in {("decimal", "letter"), ("letter", "roman")} and (
            left > stack[-1][2] + 20 or (chars > 0 and left >= stack[-1][2] - 20)
        ):
            prefix = stack[-1][3]
        else:
            stack.clear()
            prefix = ()
        item.number = prefix + item.number
        item.level = len(item.number) - 1
        stack.append((nid, family, left, item.number))
