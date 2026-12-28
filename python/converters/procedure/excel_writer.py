from __future__ import annotations

import math
import json
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .models import ConversionDocument


BASE_HEADERS = ["验证规程ID", "覆盖需求", "用例标识", "验证用例", "配置文件", "验证目标", "验证说明", "验证步骤", "合格判据"]
BASE_COLUMN_WIDTHS = [24, 25, 28, 40, 34, 48, 48, 62, 62]
# Backward-compatible names used by the existing regression tests.
HEADERS = BASE_HEADERS
COLUMN_WIDTHS = BASE_COLUMN_WIDTHS


class ExcelWriteError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _line_estimate(value: str, width: int) -> int:
    if not value:
        return 1
    return sum(max(1, math.ceil(len(line) / max(8, int(width * 1.65)))) for line in value.split("\n"))


def write_xlsx(document: ConversionDocument, destination: Path) -> None:
    headers = BASE_HEADERS + (["图片配置", "合格判据附注", "附注图片配置"] if document.include_images else [])
    column_widths = BASE_COLUMN_WIDTHS + ([48, 62, 48] if document.include_images else [])
    text_notes = not document.include_images and any(function.notes for function in document.functions)
    if text_notes:
        headers.append("合格判据附注")
        column_widths.append(62)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "规程转换"
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:{get_column_letter(len(headers))}1"

    header_fill = PatternFill("solid", fgColor="1D1D1F")
    header_font = Font(name="Microsoft YaHei", size=10.5, bold=True, color="FFFFFF")
    body_font = Font(name="Microsoft YaHei", size=10, color="1D1D1F")
    border_side = Side(style="thin", color="D9D9D9")
    border = Border(left=border_side, right=border_side, top=border_side, bottom=border_side)
    body_alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)

    for column, header in enumerate(headers, 1):
        cell = sheet.cell(1, column, header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
        sheet.column_dimensions[get_column_letter(column)].width = column_widths[column - 1]
    sheet.row_dimensions[1].height = 30

    row = 2
    for function in document.functions:
        start_row = row
        steps = function.steps or [None]
        base_values = [
            function.procedure_id,
            "\n".join(function.requirements),
            "\n".join(function.case_ids),
            "\n".join(function.test_cases),
            "\n".join(function.config_files),
            function.objective,
            function.description,
        ]
        note_text = "\n\n".join(note.text for note in function.notes if note.text)
        note_placements = sorted(
            [placement for note in function.notes for placement in note.image_placements],
            key=lambda item: (item.note_index or 0, item.sequence_index, item.image_order),
        )
        note_image_payload = ""
        if document.include_images and note_placements:
            note_image_payload = json.dumps(
                [item.excel_dict() for item in note_placements],
                ensure_ascii=False,
                separators=(",", ":"),
            )
            if len(note_image_payload) > 32767:
                raise ExcelWriteError("NOTE_IMAGE_CONFIG_TOO_LARGE", f"验证功能 {function.source_number} 的附注图片配置超过 Excel 单元格上限。")
        if len(note_text) > 32767:
            raise ExcelWriteError("NOTE_TEXT_TOO_LARGE", f"验证功能 {function.source_number} 的合格判据附注超过 Excel 单元格上限。")
        for step in steps:
            if row == start_row:
                for column, value in enumerate(base_values, 1):
                    sheet.cell(row, column, value)
                if text_notes:
                    sheet.cell(row, 10, note_text)
                if document.include_images:
                    sheet.cell(row, 11, note_text)
                    sheet.cell(row, 12, note_image_payload)
            step_text = step.display_text if step else ""
            criterion_text = "\n".join(step.criteria) if step else ""
            sheet.cell(row, 8, step_text)
            sheet.cell(row, 9, criterion_text)
            if document.include_images and step and step.image_placements:
                payload = json.dumps(
                    [item.excel_dict() for item in sorted(step.image_placements, key=lambda item: (item.sequence_index, item.image_order))],
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                if len(payload) > 32767:
                    raise ExcelWriteError("IMAGE_CONFIG_TOO_LARGE", f"步骤 {step.key} 的图片配置超过 Excel 单元格上限。")
                sheet.cell(row, 10, payload)
            estimated = max(_line_estimate(step_text, column_widths[7]), _line_estimate(criterion_text, column_widths[8]))
            sheet.row_dimensions[row].height = min(240, max(28, estimated * 16))
            row += 1
        end_row = row - 1
        if end_row > start_row:
            for column in range(1, 8):
                sheet.merge_cells(start_row=start_row, start_column=column, end_row=end_row, end_column=column)
            if text_notes:
                sheet.merge_cells(start_row=start_row, start_column=10, end_row=end_row, end_column=10)
            if document.include_images:
                for column in range(11, 13):
                    sheet.merge_cells(start_row=start_row, start_column=column, end_row=end_row, end_column=column)

    for row_cells in sheet.iter_rows(min_row=2, max_row=max(2, row - 1), min_col=1, max_col=len(headers)):
        for cell in row_cells:
            cell.font = body_font
            cell.alignment = body_alignment
            cell.border = border

    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.print_title_rows = "1:1"
    destination.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(destination)

    verification = load_workbook(destination, read_only=False, data_only=False)
    try:
        verified_sheet = verification["规程转换"]
        if [verified_sheet.cell(1, index).value for index in range(1, len(headers) + 1)] != headers:
            raise RuntimeError("Excel 表头校验失败")
    finally:
        verification.close()
