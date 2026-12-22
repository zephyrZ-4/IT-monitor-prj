from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from pathlib import Path

from docx import Document
from docx.text.paragraph import Paragraph

from .images import ParagraphImage, extract_image_inventory
from .models import CriterionNote, ConversionDocument, ImagePlacement, ParseWarning, PendingCriterion, Step, ValidationFunction
from .ooxml import NumberToken, clean_number_label, paragraph_number_tokens


SECTION_NAMES = ["验证规程ID", "覆盖需求", "验证用例", "验证目标", "验证说明", "验证步骤", "合格判据"]
LEVEL4_PATTERN = re.compile(r"^\s*((?:\d+\.){3}\d+)\s+(.+)$")
LEVEL5_PREFIX_PATTERN = re.compile(r"^\s*(?:\d+\.){4}\d+\s+")
PRIMARY_PATTERN = re.compile(r"^\s*([a-z]{1,2})\s*[.、)）:：]\s*(.*)$", re.IGNORECASE)
CHILD_PATTERN = re.compile(r"^\s*(\d+)\s*[)）.、:：]\s*(.*)$")
SUMMARY_PATTERN = re.compile(r"^\s*上述(?:判据|结果).{0,8}(?:均正确|正确)")
CRITERION_PREFIX = re.compile(r"^\s*步骤\s*(.+?)\s*中\s*[，,:：]?\s*(.*)$", re.DOTALL)
NOTE_PATTERN = re.compile(r"^\s*注\s*[：:]")


class ParseStopped(Exception):
    def __init__(self, warnings: list[ParseWarning]):
        super().__init__(warnings[0].message if warnings else "解析已停止")
        self.warnings = warnings


@dataclass
class ParagraphItem:
    index: int
    paragraph: Paragraph
    text: str
    style_name: str
    number: NumberToken | None
    images: list[ParagraphImage]


def _image_placements(
    item: ParagraphItem,
    function_number: str,
    function_name: str,
    area: str,
    step_key: str,
    criterion_index: int | None,
    preceding_text: str,
    after_text_index: int,
    note_index: int | None = None,
) -> list[ImagePlacement]:
    return [
        ImagePlacement(
            placement_id=f"img-{image.occurrence_index:04d}",
            function_number=function_number,
            function_name=function_name,
            area=area,
            step_key=step_key,
            criterion_index=criterion_index,
            sequence_index=item.index + 1,
            after_text_index=after_text_index,
            preceding_text=preceding_text,
            subheading="",
            image_order=index,
            caption=image.caption,
            media_part=image.media_part,
            note_index=note_index,
        )
        for index, image in enumerate(item.images, 1)
    ]


def _clean_text(text: str) -> str:
    lines = [line.rstrip() for line in text.replace("\r", "").split("\n")]
    return "\n".join(lines).strip()


def _heading_name(text: str) -> str:
    return LEVEL5_PREFIX_PATTERN.sub("", text.strip()).strip()


def _style_level(style_name: str) -> int | None:
    match = re.fullmatch(r"\s*([1-9])级\s*", style_name or "")
    return int(match.group(1)) if match else None


def _alpha_value(label: str) -> int:
    normalized = label.lower()
    if normalized and len(set(normalized)) == 1:
        return (len(normalized) - 1) * 26 + ord(normalized[0]) - 96
    value = 0
    for char in normalized:
        value = value * 26 + ord(char) - 96
    return value


def _alpha_label(value: int) -> str:
    repeat, remainder = divmod(value - 1, 26)
    return chr(97 + remainder) * (repeat + 1)


def _excel_alpha_label(value: int) -> str:
    result = ""
    while value:
        value, remainder = divmod(value - 1, 26)
        result = chr(97 + remainder) + result
    return result


def _plain_values(items: list[ParagraphItem]) -> list[str]:
    return [item.text for item in items if item.text]


def _plain_text(items: list[ParagraphItem]) -> str:
    return "\n".join(_plain_values(items))


def _parse_use_case(items: list[ParagraphItem]) -> tuple[list[str], list[str], list[str]]:
    mapping: dict[str, list[str]] = {"用例标识": [], "验证用例": [], "配置文件": []}
    current_key: str | None = None
    for item in items:
        text = item.text
        if not text:
            continue
        matched = False
        for key in mapping:
            match = re.match(rf"^\s*{key}\s*[：:]\s*(.*)$", text, re.DOTALL)
            if match:
                current_key = key
                value = match.group(1).strip()
                if value:
                    mapping[key].append(value)
                matched = True
                break
        if matched:
            continue
        if current_key:
            if mapping[current_key]:
                mapping[current_key][-1] += "\n" + text
            else:
                mapping[current_key].append(text)
    return mapping["用例标识"], mapping["验证用例"], mapping["配置文件"]


def _number_marker(item: ParagraphItem) -> tuple[str, str] | None:
    primary = PRIMARY_PATTERN.match(item.text)
    if primary:
        return "primary", primary.group(1).lower() + "\0" + primary.group(2).strip()
    child = CHILD_PATTERN.match(item.text)
    if child:
        return "child", child.group(1) + "\0" + child.group(2).strip()

    token = item.number
    if token is None:
        return None
    label = clean_number_label(token.label)
    if token.number_format in {"lowerLetter", "upperLetter"}:
        matches = re.findall(r"[A-Za-z]+", label)
        if matches:
            return "primary_auto", matches[-1].lower() + "\0" + item.text
    if token.number_format == "decimal":
        matches = re.findall(r"\d+", label)
        if matches:
            return "child_auto", matches[-1] + "\0" + item.text
    return None


def _parse_steps(items: list[ParagraphItem], function_number: str, function_name: str, include_images: bool) -> list[Step]:
    steps: list[Step] = []
    current: Step | None = None
    current_parent: str | None = None
    seen_keys: set[str] = set()
    last_primary_value = 0
    child_values: dict[str, int] = {}
    warnings: list[ParseWarning] = []
    note_mode = False
    preceding_text = ""
    current_text_index = 0

    for item in items:
        text = item.text.strip()
        marker = _number_marker(item) if text else None
        if marker is not None:
            note_mode = False
        elif text and NOTE_PATTERN.match(text):
            note_mode = True

        if include_images and item.images and not note_mode:
            if current is None:
                warnings.append(ParseWarning("IMAGE_ANCHOR_UNRESOLVED", "验证步骤中的图片无法归属到具体步骤。", function_name, preceding_text))
            else:
                current.image_placements.extend(
                    _image_placements(item, function_number, function_name, "step", current.key, None, preceding_text, current_text_index)
                )
        if not text:
            continue
        if re.fullmatch(r"验证步骤如下\s*[：:]?", text):
            continue
        if marker is None:
            if current is None:
                warnings.append(ParseWarning("STEP_NUMBER_MISSING", "无法识别验证步骤编号。", function_name, text))
                continue
            current.body = f"{current.body}\n{text}".strip()
            preceding_text = text
            current_text_index += 1
            continue

        marker_type, payload = marker
        marker_value, body = payload.split("\0", 1)
        if marker_type in {"primary", "primary_auto"}:
            key = _alpha_label(last_primary_value + 1) if marker_type == "primary_auto" else marker_value.lower()
            numeric_value = _alpha_value(key)
            if last_primary_value and numeric_value != last_primary_value + 1:
                warnings.append(ParseWarning("STEP_SEQUENCE_GAP", f"一级步骤从 {_alpha_label(last_primary_value)} 跳到 {key}，编号不连续。", function_name, text))
            last_primary_value = numeric_value
            current_parent = key
            child_values[key] = 0
            display = key
            parent_key = None
        else:
            if current_parent is None:
                warnings.append(ParseWarning("STEP_PARENT_MISSING", "子步骤缺少可识别的一级步骤。", function_name, text))
                continue
            previous_child = child_values.get(current_parent, 0)
            child_number = previous_child + 1 if marker_type == "child_auto" else int(marker_value)
            if previous_child and child_number != previous_child + 1:
                warnings.append(ParseWarning("SUBSTEP_SEQUENCE_GAP", f"步骤 {current_parent} 的子步骤编号不连续。", function_name, text))
            child_values[current_parent] = child_number
            key = f"{current_parent}-{child_number}"
            display = key
            parent_key = current_parent

        if key in seen_keys:
            warnings.append(ParseWarning("STEP_DUPLICATE", f"步骤编号 {key} 重复。", function_name, text))
            continue
        seen_keys.add(key)
        current = Step(key=key, display_number=display, parent_key=parent_key, body=body.strip())
        steps.append(current)
        preceding_text = text
        current_text_index = 1 if body.strip() else 0

    if not steps:
        warnings.append(ParseWarning("STEP_EMPTY", "未解析到任何验证步骤。", function_name))
    if warnings:
        raise ParseStopped(warnings)
    return steps


def _expand_step_expression(expression: str) -> list[str] | None:
    normalized = re.sub(r"\s+", "", expression.lower())
    normalized = normalized.replace("步骤", "")
    if not re.fullmatch(r"[a-z]{1,2}(?:(?:[、,，]|[~～\-]|至)[a-z]{1,2})*", normalized):
        return None
    range_match = re.fullmatch(r"([a-z]{1,2})(?:[~～\-]|至)([a-z]{1,2})", normalized)
    if range_match:
        start = _alpha_value(range_match.group(1))
        end = _alpha_value(range_match.group(2))
        if end < start or end - start > 52:
            return None
        return [_alpha_label(value) for value in range(start, end + 1)]
    return [part for part in re.split(r"[、,，]", normalized) if part]


def _bind_criteria(items: list[ParagraphItem], function: ValidationFunction, include_images: bool) -> None:
    step_map = {step.key: step for step in function.steps}
    primary_steps = [step for step in function.steps if step.parent_key is None]
    alias_map: dict[str, list[str]] = {}
    for index, step in enumerate(primary_steps, 1):
        for alias in {step.key, _alpha_label(index), _excel_alpha_label(index)}:
            alias_map.setdefault(alias, []).append(step.key)
    warnings: list[ParseWarning] = []
    last_primary_targets: list[str] | None = None
    last_text_holder: tuple[str, int] | None = None
    note_mode = False
    current_note: CriterionNote | None = None
    note_text_count = 0
    preceding_text = ""
    text_counts: dict[tuple[str, int], int] = {}

    def store_criterion(text: str, targets: list[str]) -> tuple[str, int]:
        if len(targets) > 1:
            pending = PendingCriterion(str(uuid.uuid4()), text, targets, function.name)
            function.pending_criteria.append(pending)
            holder = ("pending", len(function.pending_criteria) - 1)
            text_counts[holder] = 1
            return holder
        step_map[targets[0]].criteria.append(text)
        holder = (targets[0], len(step_map[targets[0]].criteria) - 1)
        text_counts[holder] = 1
        return holder

    for item in items:
        text = item.text.strip()
        match = CRITERION_PREFIX.match(text) if text else None
        marker = _number_marker(item) if text else None
        if match or (marker and marker[0] in {"child", "child_auto"}):
            note_mode = False
            current_note = None

        starts_note = bool(text and NOTE_PATTERN.match(text))
        if starts_note:
            current_note = CriterionNote(index=len(function.notes) + 1, text=text)
            function.notes.append(current_note)
            note_mode = True
            note_text_count = 1
            last_primary_targets = None
            last_text_holder = None
            preceding_text = text

        if note_mode:
            if include_images and item.images and current_note is not None:
                current_note.image_placements.extend(
                    _image_placements(
                        item,
                        function.source_number,
                        function.name,
                        "criterion_note",
                        "",
                        None,
                        preceding_text,
                        note_text_count,
                        current_note.index,
                    )
                )
            if starts_note:
                continue
            if text and current_note is not None:
                current_note.text = f"{current_note.text}\n{text}".strip()
                note_text_count += 1
                preceding_text = text
            continue

        if include_images and item.images:
            if last_text_holder is None:
                warnings.append(ParseWarning("IMAGE_ANCHOR_UNRESOLVED", "合格判据中的图片无法归属到具体判据。", function.name, preceding_text))
            else:
                holder, criterion_index = last_text_holder
                if holder == "pending":
                    pending = function.pending_criteria[criterion_index]
                    pending.image_placements.extend(
                        _image_placements(item, function.source_number, function.name, "criterion", "", criterion_index + 1, preceding_text, text_counts.get(last_text_holder, 0))
                    )
                else:
                    step_map[holder].image_placements.extend(
                        _image_placements(item, function.source_number, function.name, "criterion", holder, criterion_index + 1, preceding_text, text_counts.get(last_text_holder, 0))
                    )
        if not text or re.fullmatch(r"合格判据如下\s*[：:]?", text):
            continue
        if SUMMARY_PATTERN.match(text):
            preceding_text = text
            continue
        if match:
            targets = _expand_step_expression(match.group(1))
            if not targets:
                warnings.append(ParseWarning("CRITERION_REFERENCE_INVALID", "无法识别合格判据中的步骤编号。", function.name, text))
                last_primary_targets = None
                continue
            resolved_targets: list[str] = []
            missing: list[str] = []
            ambiguous: list[str] = []
            for target in targets:
                candidates = list(dict.fromkeys(alias_map.get(target, [])))
                if not candidates:
                    missing.append(target)
                elif len(candidates) > 1:
                    ambiguous.append(target)
                else:
                    resolved_targets.append(candidates[0])
            if missing:
                warnings.append(ParseWarning("CRITERION_STEP_NOT_FOUND", f"合格判据引用了不存在的步骤：{'、'.join(missing)}。", function.name, text))
                last_primary_targets = None
                continue
            if ambiguous:
                warnings.append(ParseWarning("CRITERION_STEP_AMBIGUOUS", f"步骤引用存在两种编号解释：{'、'.join(ambiguous)}。", function.name, text))
                last_primary_targets = None
                continue
            # The leading reference is used only to locate the target step.  The
            # exported criterion contains the actual assertion text without the
            # redundant "步骤x中" prefix.
            last_text_holder = store_criterion(match.group(2).strip(), resolved_targets)
            last_primary_targets = resolved_targets
            preceding_text = text
            continue

        if last_primary_targets and marker and marker[0] in {"child", "child_auto"}:
            marker_type, payload = marker
            marker_value, body = payload.split("\0", 1)
            child_number = int(marker_value)
            child_targets = [f"{target}-{child_number}" for target in last_primary_targets]
            missing_children = [target for target in child_targets if target not in step_map]
            if missing_children:
                warnings.append(ParseWarning(
                    "CRITERION_SUBSTEP_NOT_FOUND",
                    f"合格判据子项没有对应的验证子步骤：{'、'.join(missing_children)}。",
                    function.name,
                    text,
                ))
                last_text_holder = None
                continue
            if marker_type == "child":
                criterion_text = text
            else:
                label = item.number.label.strip() if item.number else f"{child_number})"
                criterion_text = f"{label}{body}"
            last_text_holder = store_criterion(criterion_text, child_targets)
            preceding_text = text
            continue

        if last_primary_targets and last_text_holder and (item.number is None or item.number.number_format not in {"lowerLetter", "upperLetter"}):
            holder, index = last_text_holder
            continuation = text
            if item.number is not None:
                marker = item.number.label.strip()
                continuation = f"{marker}{text}" if marker else text
            if holder == "pending":
                function.pending_criteria[index].text += "\n" + continuation
            else:
                step_map[holder].criteria[index] += "\n" + continuation
            text_counts[last_text_holder] = text_counts.get(last_text_holder, 0) + 1
            preceding_text = text
            continue
        warnings.append(ParseWarning("CRITERION_REFERENCE_MISSING", "合格判据没有以明确的“步骤x中”开头。", function.name, text))
        last_primary_targets = None
        last_text_holder = None
        preceding_text = text

    if warnings:
        raise ParseStopped(warnings)


def _parse_function(items: list[ParagraphItem], source_file_name: str, include_images: bool) -> ValidationFunction:
    heading = items[0]
    title_match = LEVEL4_PATTERN.match(heading.text)
    source_number = title_match.group(1) if title_match else (clean_number_label(heading.number.label) if heading.number else "")
    function_name = title_match.group(2).strip() if title_match else heading.text.strip()

    markers: list[tuple[int, str]] = []
    for index, item in enumerate(items[1:], 1):
        name = _heading_name(item.text)
        if name in SECTION_NAMES and (_style_level(item.style_name) == 5 or name == item.text.strip() or LEVEL5_PREFIX_PATTERN.match(item.text)):
            markers.append((index, name))

    names = [name for _, name in markers]
    warnings: list[ParseWarning] = []
    if names != SECTION_NAMES:
        missing = [name for name in SECTION_NAMES if name not in names]
        duplicates = sorted({name for name in names if names.count(name) > 1})
        if missing:
            warnings.append(ParseWarning("SECTION_MISSING", f"缺少五级栏目：{'、'.join(missing)}。", function_name))
        if duplicates:
            warnings.append(ParseWarning("SECTION_DUPLICATE", f"五级栏目重复：{'、'.join(duplicates)}。", function_name))
        if not missing and not duplicates:
            warnings.append(ParseWarning("SECTION_ORDER_INVALID", "七个五级栏目的顺序不正确。", function_name, "、".join(names)))
        raise ParseStopped(warnings)

    sections: dict[str, list[ParagraphItem]] = {}
    for marker_index, (start, name) in enumerate(markers):
        end = markers[marker_index + 1][0] if marker_index + 1 < len(markers) else len(items)
        sections[name] = items[start + 1:end]

    procedure_values = _plain_values(sections["验证规程ID"])
    if not procedure_values:
        raise ParseStopped([ParseWarning("PROCEDURE_ID_EMPTY", "验证规程ID为空。", function_name)])
    procedure_id = procedure_values[0]
    case_ids, test_cases, config_files = _parse_use_case(sections["验证用例"])
    steps = _parse_steps(sections["验证步骤"], source_number, function_name, include_images)
    function = ValidationFunction(
        source_number=source_number,
        name=function_name,
        procedure_id=procedure_id,
        requirements=_plain_values(sections["覆盖需求"]),
        case_ids=case_ids,
        test_cases=test_cases,
        config_files=config_files,
        objective=_plain_text(sections["验证目标"]),
        description=_plain_text(sections["验证说明"]),
        steps=steps,
    )
    _bind_criteria(sections["合格判据"], function, include_images)
    order_counters: dict[tuple[str, str, int | None], int] = {}
    for step in function.steps:
        for placement in sorted(step.image_placements, key=lambda item: item.sequence_index):
            key = (placement.area, placement.step_key, placement.criterion_index)
            order_counters[key] = order_counters.get(key, 0) + 1
            placement.image_order = order_counters[key]
    for pending in function.pending_criteria:
        for image_order, placement in enumerate(sorted(pending.image_placements, key=lambda item: item.sequence_index), 1):
            placement.image_order = image_order
    for note in function.notes:
        for image_order, placement in enumerate(sorted(note.image_placements, key=lambda item: item.sequence_index), 1):
            placement.image_order = image_order
    return function


def parse_docx(source: Path, include_images: bool = False) -> ConversionDocument:
    document = Document(source)
    paragraphs = document.paragraphs
    tokens = paragraph_number_tokens(document)
    inventory = extract_image_inventory(document) if include_images else None
    items = [
        ParagraphItem(
            index=index,
            paragraph=paragraph,
            text=_clean_text(paragraph.text),
            style_name=paragraph.style.name if paragraph.style else "",
            number=tokens[index],
            images=inventory.paragraph_images.get(index, []) if inventory else [],
        )
        for index, paragraph in enumerate(paragraphs)
    ]

    starts: list[int] = []
    for index, item in enumerate(items):
        if _style_level(item.style_name) == 4 or LEVEL4_PATTERN.match(item.text):
            starts.append(index)
    if not starts:
        raise ParseStopped([ParseWarning("FUNCTION_NOT_FOUND", "文档中未发现第四级验证功能标题。")])

    functions: list[ValidationFunction] = []
    for position, start in enumerate(starts):
        next_level4 = starts[position + 1] if position + 1 < len(starts) else len(items)
        end = next_level4
        for candidate_index in range(start + 1, next_level4):
            candidate_level = _style_level(items[candidate_index].style_name)
            if candidate_level is not None and candidate_level <= 4:
                end = candidate_index
                break
        functions.append(_parse_function(items[start:end], source.name, include_images))
    return ConversionDocument(source_file_name=source.name, functions=functions, include_images=include_images)


def apply_copy_all(document: ConversionDocument) -> None:
    for function in document.functions:
        step_map = {step.key: step for step in function.steps}
        for pending in function.pending_criteria:
            for target in pending.candidate_steps:
                step = step_map[target]
                step.criteria.append(pending.text)
                criterion_index = len(step.criteria)
                step.image_placements.extend(
                    placement.for_step(target, criterion_index) for placement in pending.image_placements
                )
        function.pending_criteria.clear()
