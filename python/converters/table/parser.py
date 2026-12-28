from __future__ import annotations

import re
import shutil
import uuid
import zipfile
from dataclasses import dataclass, replace
from pathlib import Path, PurePosixPath

from docx.oxml.ns import qn

from python.converters.procedure.models import ImagePlacement, ParseWarning
from python.converters.procedure.parser import NOTE_PATTERN

from .models import TableConversionDocument, TableDetailRow, TableGroup
from .word import open_word_document
from .hierarchy import NUMBER, StepBlock, group_items, paragraph_outline, automatic_number, automatic_marker_kind, stitch_independent_lists


PROCEDURE_HEADERS = ["验证规程ID", "覆盖需求ID", "验证目的", "验证方法", "验证环境", "验证输入", "验证步骤", "期望结果", "编写人员"]
REPORT_HEADERS = ["验证结果ID", "验证规程ID", "验证用例ID", "被测对象", "实际结果", "验证结论", "执行人员", "执行时间"]
THOUGHT_PREFIX = re.compile(r"^(?:【验证思路】|\[COM\]\s*验证思路)\s*[:：]")
THOUGHT_FIELD = "[COM]验证思路"
STANDARD_HEADERS = {header: header for header in PROCEDURE_HEADERS + REPORT_HEADERS}


class TableParseStopped(Exception):
    def __init__(self, warnings: list[ParseWarning]):
        super().__init__(warnings[0].message if warnings else "解析已停止")
        self.warnings = warnings


@dataclass
class CellItem:
    text: str
    media_parts: list[str]
    paragraph_index: int
    number: tuple[int, ...] | None = None
    level: int | None = None
    is_heading: bool = False
    marker_kind: str | None = None
    number_is_explicit: bool = False
    media_lines: list[int] | None = None


def _cell_items(cell) -> list[CellItem]:
    result: list[CellItem] = []
    counters = {}
    for index, paragraph in enumerate(cell.paragraphs, 1):
        media_parts: list[str] = []
        media_lines = []
        line_index = 0
        for node in paragraph._p.iter(qn("a:blip"), qn("w:br"), qn("w:cr")):
            if node.tag != qn("a:blip"):
                if node.get(qn("w:type"), "textWrapping") == "textWrapping":
                    line_index += 1
                continue
            relationship_id = node.get(qn("r:embed"))
            relationship = cell.part.rels.get(relationship_id) if relationship_id else None
            if relationship is None or relationship.is_external:
                continue
            media_part = str(relationship.target_part.partname).lstrip("/")
            if media_part.startswith("word/media/"):
                media_parts.append(media_part)
                media_lines.append(line_index)
        raw = paragraph.text.replace("\r", "")
        text = raw.strip()
        leading = raw[:len(raw) - len(raw.lstrip())].count("\n")
        media_lines = [min(text.count("\n"), max(0, line - leading)) for line in media_lines]
        match = NUMBER.match(text)
        number = tuple(int(part) for part in match.group(1).replace("．", ".").split(".")) if match else None
        if number is None:
            number = automatic_number(paragraph, counters)
        level, is_heading = paragraph_outline(paragraph)
        result.append(CellItem(
            text,
            media_parts,
            index,
            number,
            level,
            is_heading,
            automatic_marker_kind(paragraph),
            number_is_explicit=match is not None,
            media_lines=media_lines,
        ))
    stitch_independent_lists(cell.paragraphs, result)
    return result


def _field_rows(table):
    for row in table.rows:
        if len(row.cells) < 2:
            continue
        label = row.cells[0].text.replace("\r", "").strip()
        if not label:
            continue
        yield STANDARD_HEADERS.get(re.sub(r"\s+", "", label), label), row


def _table_values(table) -> tuple[dict[str, str], dict[str, list[CellItem]]]:
    values: dict[str, str] = {}
    items: dict[str, list[CellItem]] = {}
    for label, row in _field_rows(table):
        values[label] = "\n".join(p.text for p in row.cells[1].paragraphs).strip()
        items[label] = _cell_items(row.cells[1])
    return values, items


def _placements(media_parts: list[str], function_key: str, function_name: str, area: str, row_key: str, sequence: int, preceding_text: str) -> list[ImagePlacement]:
    return [
        ImagePlacement(
            placement_id=f"img-{uuid.uuid4().hex[:12]}",
            function_number=function_key,
            function_name=function_name,
            area=area,
            step_key=row_key,
            criterion_index=None,
            sequence_index=sequence,
            after_text_index=1,
            preceding_text=preceding_text,
            subheading="",
            image_order=index,
            caption="",
            media_part=media_part,
        )
        for index, media_part in enumerate(media_parts, 1)
    ]


def _block_placements(block: StepBlock, key: str, area: str, row_key: str) -> list[ImagePlacement]:
    placements = []
    preceding = ""
    text_index = 0
    for item, rendered in block.entries:
        if rendered:
            preceding = rendered
            text_index += 1
        for placement in _placements(item.media_parts, key, key, area, row_key, item.paragraph_index, preceding):
            placement.after_text_index = text_index
            placements.append(placement)
    return placements


def _thought_bounds(
    items: list[CellItem], field: str, *, detect_decimal_restart: bool = False,
) -> tuple[int, int] | None:
    thought_start = next((index for index, item in enumerate(items) if item.text), None)
    if thought_start is None or not THOUGHT_PREFIX.match(items[thought_start].text):
        return None

    after_label = range(thought_start + 1, len(items))
    top_level = (
        index for index in after_label
        if items[index].text and items[index].number is not None
        and len(items[index].number) == 1
        and (items[index].number_is_explicit or items[index].marker_kind in (None, "decimal"))
    )
    first_step = next(top_level, None)
    if detect_decimal_restart and first_step is not None and items[first_step].number == (1,):
        restart = next((index for index in top_level if items[index].number == (1,)), None)
        if restart is not None:
            earlier = group_items(items[thought_start + 1:first_step])
            # A tagged thought can be its own decimal list followed by a new list at 1.
            # An earlier structured thought already supplies the section boundary.
            if not any(block.key is not None for block in earlier):
                first_step = restart
    if first_step is None:
        first_step = min(
            (index for index in after_label if items[index].text and items[index].is_heading),
            key=lambda index: items[index].level,
            default=None,
        )
    if first_step is None:
        raise TableParseStopped([ParseWarning(
            "STEP_AFTER_THOUGHT_MISSING",
            f"“{field}”的验证思路后未找到一级编号或标题，请将第一个步骤另起一段，例如“1) 第一步”。",
        )])
    return thought_start, first_step


def _split_step_blocks(
    items: list[CellItem], warnings: list[tuple[str, str]], field: str, *, separate_thought: bool,
) -> tuple[list[StepBlock], StepBlock | None]:
    bounds = _thought_bounds(items, field, detect_decimal_restart=separate_thought)
    if bounds is None:
        return group_items(items, warnings, field), None
    thought_start, first_step = bounds
    parent_entries = [(item, item.text) for item in items[:thought_start + 1]]
    if separate_thought:
        heading, heading_text = parent_entries[-1]
        parent_entries[-1] = (heading, THOUGHT_PREFIX.sub("", heading_text, count=1).lstrip())
    thought = group_items(
        items[thought_start + 1:first_step],
        warnings,
        "验证思路",
        parent_entries=parent_entries,
        omit_parent_level=separate_thought,
    )[0]
    blocks = group_items(items[first_step:], warnings, field)
    if separate_thought:
        return blocks, thought
    blocks[0].entries[:0] = thought.entries
    return blocks, None


def _step_blocks(items: list[CellItem], warnings: list[tuple[str, str]], field: str) -> list[StepBlock]:
    return _split_step_blocks(items, warnings, field, separate_thought=False)[0]


def _remove_word_thought_marker(paragraph) -> None:
    text = paragraph.text
    trimmed = text.lstrip()
    marker = THOUGHT_PREFIX.match(trimmed)
    if marker is None:
        return
    after_marker = trimmed[marker.end():]
    remaining = len(text) - len(after_marker.lstrip(" \t\u00a0\u3000"))
    text_tags = {qn(f"w:{name}") for name in ("t", "tab", "ptab", "br", "cr")}
    for node in paragraph._p.xpath("./w:r/* | ./w:hyperlink/w:r/*"):
        if not remaining:
            break
        if node.tag not in text_tags:
            continue
        value = str(node)
        if not value:
            continue
        removed = min(remaining, len(value))
        remaining -= removed
        if removed == len(value):
            node.getparent().remove(node)
        else:
            node.text = value[removed:]
            if node.text[0].isspace() or node.text[-1].isspace():
                node.set(qn("xml:space"), "preserve")


def write_split_thought_word(source: Path, destination: Path) -> None:
    """Move Word blocks, trimming the redundant field marker from the first paragraph."""
    document = open_word_document(source)
    changed = False
    for table in document.tables:
        fields = dict(_field_rows(table))
        if not set(PROCEDURE_HEADERS).issubset(fields):
            continue
        step_row = fields["验证步骤"]
        steps = step_row.cells[1]
        bounds = _thought_bounds(_cell_items(steps), "验证步骤", detect_decimal_restart=True)
        if bounds is None:
            continue

        thought_start, first_step_index = bounds
        paragraphs = steps.paragraphs
        _remove_word_thought_marker(paragraphs[thought_start])
        first_step = paragraphs[first_step_index]._p
        blocks = [node for node in reversed(list(first_step.itersiblings(preceding=True)))
                  if node.tag != qn("w:tcPr")]
        thought_row = fields.get(THOUGHT_FIELD)
        if thought_row is None:
            thought_row = table.add_row()
            thought_row.cells[0].text = THOUGHT_FIELD
            step_row._tr.addprevious(thought_row._tr)
            thought_cell = thought_row.cells[1]
            placeholder = thought_cell.paragraphs[0]._p
        else:
            thought_cell = thought_row.cells[1]
            placeholder = None
        anchor = next(node for node in thought_cell._tc if node.tag != qn("w:tcPr"))
        for block in blocks:
            anchor.addprevious(block)
        if placeholder is not None and blocks[-1].tag == qn("w:p"):
            thought_cell._tc.remove(placeholder)
        changed = True

    if not changed:
        shutil.copyfile(source, destination)
        return
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(destination, "w") as output:
        for entry in original.infolist():
            data = document.part.blob if entry.filename == "word/document.xml" else original.read(entry)
            output.writestr(entry, data)


def _validated_tables(document, expected_headers: list[str]) -> list[tuple[dict[str, str], dict[str, list[CellItem]]]]:
    parsed = [_table_values(table) for table in document.tables]
    matches = [item for item in parsed if set(expected_headers).issubset(item[0])]
    if not matches:
        raise TableParseStopped([ParseWarning("TABLE_STRUCTURE_MISSING", f"未找到包含以下字段的完整表格：{'、'.join(expected_headers)}。")])
    warnings: list[ParseWarning] = []
    for index, (values, _) in enumerate(matches, 1):
        missing_values = [header for header in expected_headers if not values.get(header, "").strip() and not (expected_headers == PROCEDURE_HEADERS and header == "期望结果")]
        if missing_values:
            warnings.append(ParseWarning("TABLE_VALUE_MISSING", f"第 {index} 个表格存在空字段：{'、'.join(missing_values)}。", source_text=str(index)))
    if warnings:
        raise TableParseStopped(warnings)
    return matches


def _note_lines(item):
    lines = item.text.split("\n")
    if len(lines) == 1 or not any(NOTE_PATTERN.match(line) for line in lines):
        yield item
        return
    for i, line in enumerate(lines):
        media = [part for part, index in zip(item.media_parts, item.media_lines or [0] * len(item.media_parts)) if index == i]
        if i == 0:
            yield replace(item, text=line.strip(), media_parts=media)
        else:
            match = NUMBER.match(line)
            number = tuple(map(int, match[1].replace("．", ".").split("."))) if match else None
            yield CellItem(line.strip(), media, item.paragraph_index, number, number_is_explicit=bool(match))


def _extract_notes(items, key, area, include_images):
    body, notes, images = [], [], []
    current = None
    for item in (line for source in items for line in _note_lines(source)):
        if NOTE_PATTERN.match(item.text):
            current = []
            notes.append(current)
            order = 0
        elif item.text and (item.number or re.match(r"^(?:[a-zA-Z]|[ivxlcdm]+)[)）]\s*", item.text)):
            current = None
        if current is None:
            body.append(item)
            continue
        if item.text:
            current.append(item.text)
        if include_images:
            for image in _placements(item.media_parts, key, key, area, "", item.paragraph_index, current[-1]):
                order += 1
                image.note_index = len(notes)
                image.after_text_index = len(current)
                image.image_order = order
                images.append(image)
    return body, "\n\n".join("\n".join(note) for note in notes), images


def _add_note(base, field, text):
    if text:
        base[field] = "\n\n".join(filter(None, (base.get(field), text)))


def _procedure_groups(
    document, include_images: bool, compatibility_warnings: list[ParseWarning], *, separate_thought: bool,
) -> list[TableGroup]:
    groups: list[TableGroup] = []
    warnings: list[ParseWarning] = []
    for values, items in _validated_tables(document, PROCEDURE_HEADERS):
        key = values["验证规程ID"]
        detected: list[tuple[str, str]] = []
        result_items, result_note, result_images = _extract_notes(items["期望结果"], key, "criterion_note", include_images)
        step_items, step_note, step_images = _extract_notes(items["验证步骤"], key, "step_note", include_images)
        results = group_items(result_items, detected, "期望结果")
        steps, thought = _split_step_blocks(
            step_items, detected, "验证步骤", separate_thought=separate_thought,
        )
        if not steps:
            warnings.append(ParseWarning("STEP_EMPTY", "未解析到验证步骤，请检查附注的位置。", key))
            continue
        if len(steps) != len(results):
            compatibility_warnings.append(ParseWarning(
                "RESULT_COUNT_MISMATCH_CONTINUED",
                f"验证步骤有 {len(steps)} 条，期望结果有 {len(results)} 条；已保留全部步骤并按一级编号对应，缺失结果留空。",
                key,
            ))
        if not results:
            pairs = [(step, None) for step in steps]
        elif steps and all(block.key is not None for block in steps) and all(block.key is not None for block in results):
            step_keys = [block.key for block in steps]
            result_keys = [block.key for block in results]
            keys_are_reliable = (
                len(set(step_keys)) == len(step_keys)
                and len(set(result_keys)) == len(result_keys)
                and set(result_keys).issubset(step_keys)
            )
            if keys_are_reliable:
                by_key = {block.key: block for block in results}
                pairs = [(step, by_key.get(step.key)) for step in steps]
            else:
                compatibility_warnings.append(ParseWarning(
                    "NUMBERING_MAPPING_FALLBACK",
                    "验证步骤与期望结果的隐藏编号无法唯一匹配，已保留全部内容并按文档顺序对应。",
                    key,
                ))
                count = max(len(steps), len(results))
                pairs = [
                    (
                        steps[index] if index < len(steps) else StepBlock(None),
                        results[index] if index < len(results) else None,
                    )
                    for index in range(count)
                ]
        else:
            compatibility_warnings.append(ParseWarning(
                "NUMBERING_MAPPING_FALLBACK",
                "验证步骤或期望结果缺少可用于唯一匹配的编号，已保留全部内容并按文档顺序对应。",
                key,
            ))
            count = max(len(steps), len(results))
            pairs = [
                (
                    steps[index] if index < len(steps) else StepBlock(None),
                    results[index] if index < len(results) else None,
                )
                for index in range(count)
            ]
        rows: list[TableDetailRow] = []
        for row_index, (step, result) in enumerate(pairs, 1):
            row_key = ".".join(map(str, step.key)) if step.key else str(row_index)
            placements: list[ImagePlacement] = []
            if include_images:
                if thought is not None and row_index == 1:
                    placements.extend(_block_placements(thought, key, THOUGHT_FIELD, row_key))
                for block, area in [(step, "step"), (result, "expected_result")]:
                    if block is None:
                        continue
                    placements.extend(_block_placements(block, key, area, row_key))
            rows.append(TableDetailRow(row_key, {"验证步骤": step.text, "期望结果": result.text if result else ""}, placements))
        base = {header: value for header, value in values.items() if header not in {"验证步骤", "期望结果"}}
        base["验证输入"] = "\n".join(block.text for block in group_items(items["验证输入"], detected, "验证输入"))
        if separate_thought:
            existing = base.get(THOUGHT_FIELD, "")
            extracted = thought.text if thought is not None else ""
            base[THOUGHT_FIELD] = "\n".join(dict.fromkeys(text for text in (extracted, existing) if text))
        compatibility_warnings.extend(
            ParseWarning("NUMBERING_FORMAT_NORMALIZED", message, key, source_text)
            for message, source_text in detected
        )
        _add_note(base, "验证步骤附注", step_note)
        _add_note(base, "合格判据附注", result_note)
        groups.append(TableGroup(key, key, base, rows, step_images + result_images))
    if warnings:
        raise TableParseStopped(warnings)
    return groups


def _report_groups(document, include_images: bool, compatibility_warnings: list[ParseWarning], *, version_one: bool) -> list[TableGroup]:
    groups: list[TableGroup] = []
    warnings: list[ParseWarning] = []
    for values, items in _validated_tables(document, REPORT_HEADERS):
        key = values["验证结果ID"]
        detected: list[tuple[str, str]] = []
        result_items, note, note_images = _extract_notes(items["实际结果"], key, "actual_result_note", include_images)
        if include_images:
            for item in result_items:
                if item.text:
                    break
                if item.media_parts:
                    warnings.append(ParseWarning("IMAGE_ANCHOR_UNRESOLVED", "实际结果中的图片前没有可归属的文字结果。", key))
                    break
        if version_one:
            blocks = _step_blocks(result_items, detected, "实际结果")
        else:
            blocks = []
            for item in result_items:
                if item.text:
                    blocks.append(StepBlock(None, [(item, item.text)]))
                elif blocks:
                    blocks[-1].entries.append((item, ""))
        compatibility_warnings.extend(
            ParseWarning("NUMBERING_FORMAT_NORMALIZED", message, key, source_text)
            for message, source_text in detected
        )
        if not blocks:
            warnings.append(ParseWarning("RESULT_EMPTY", "未解析到任何实际结果。", key))
            continue
        rows = []
        for index, block in enumerate(blocks, 1):
            row_key = str(index)
            placements = _block_placements(block, key, "actual_result", row_key) if include_images else []
            rows.append(TableDetailRow(row_key, {"实际结果": block.text}, placements))
        base = {
            header: value for header, value in values.items()
            if header != "实际结果" and (version_one or header in REPORT_HEADERS)
        }
        _add_note(base, "实际结果附注", note)
        groups.append(TableGroup(key, key, base, rows, note_images))
    if warnings:
        raise TableParseStopped(warnings)
    return groups


def parse_table_document(path: Path, kind: str, include_images: bool = False) -> TableConversionDocument:
    document = open_word_document(path)
    compatibility_warnings: list[ParseWarning] = []
    if kind in {"procedure_v1", "procedure_split_thought"}:
        separate_thought = kind == "procedure_split_thought"
        headers = [*PROCEDURE_HEADERS, THOUGHT_FIELD] if separate_thought else PROCEDURE_HEADERS
        detail_headers = ["验证步骤", "期望结果"]
        groups = _procedure_groups(document, include_images, compatibility_warnings, separate_thought=separate_thought)
    elif kind in {"report", "report_v1"}:
        headers = REPORT_HEADERS
        detail_headers = ["实际结果"]
        groups = _report_groups(document, include_images, compatibility_warnings, version_one=kind == "report_v1")
    else:
        raise ValueError("未知的表格转换类型。")
    output_headers = list(dict.fromkeys([*headers, *(header for group in groups for header in group.base_values)]))
    if include_images and "附注图片配置" in output_headers:
        raise TableParseStopped([ParseWarning("RESERVED_FIELD_NAME", "“附注图片配置”是系统生成的列，请改用其他自定义字段名。")])
    if include_images and "图片配置" in output_headers:
        raise TableParseStopped([ParseWarning("RESERVED_FIELD_NAME", "“图片配置”是系统生成的列，请改用其他自定义字段名。")])
    return TableConversionDocument(path.name, kind, output_headers, detail_headers, groups, include_images, warnings=compatibility_warnings)
