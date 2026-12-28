from __future__ import annotations

import json
import math
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from python.converters.procedure.excel_writer import ExcelWriteError

from .models import TableConversionDocument


def _line_estimate(value: str, width: int) -> int:
    if not value:
        return 1
    return sum(max(1, math.ceil(len(line) / max(8, int(width * 1.65)))) for line in value.split("\n"))


def _write_text(sheet, row: int, column: int, value: str) -> None:
    cell = sheet.cell(row, column)
    if len(value) > 32767:
        raise ExcelWriteError("CELL_TEXT_TOO_LARGE", f"{cell.coordinate} 的文本超过 Excel 单元格上限。")
    cell.value = value
    cell.data_type = "s"


def write_table_xlsx(document: TableConversionDocument, destination: Path) -> None:
    headers = document.headers + (["图片配置"] if document.include_images else [])
    widths = [28 if header.endswith("ID") else 32 for header in document.headers]
    for detail in document.detail_headers:
        widths[document.headers.index(detail)] = 62
    if document.include_images:
        # Keep the existing image column before newly extracted notes.
        note_fields = {"验证步骤附注", "合格判据附注", "实际结果附注"}
        headers = [h for h in document.headers if h not in note_fields] + ["图片配置"] + [
            h for h in document.headers if h in note_fields
        ]
        widths = [48 if h == "图片配置" else widths[document.headers.index(h)] for h in headers]
    has_note_images = document.include_images and any(group.note_images for group in document.groups)
    if has_note_images:
        headers.append("附注图片配置")
        widths.append(48)
    for index, header in enumerate(headers):
        if header.endswith("附注"):
            widths[index] = 62

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = {
        "procedure_split_thought": "验证规程_剥离验证思路",
        "report": "报告转换",
        "report_v1": "验证报告_V1",
    }.get(document.kind, "规程转换_V1")
    sheet.sheet_view.showGridLines = False
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:{get_column_letter(len(headers))}1"
    header_fill = PatternFill("solid", fgColor="1D1D1F")
    header_font = Font(name="Microsoft YaHei", size=10.5, bold=True, color="FFFFFF")
    body_font = Font(name="Microsoft YaHei", size=10, color="1D1D1F")
    side = Side(style="thin", color="D9D9D9")
    border = Border(left=side, right=side, top=side, bottom=side)
    alignment = Alignment(horizontal="left", vertical="top", wrap_text=True)

    for column, header in enumerate(headers, 1):
        _write_text(sheet, 1, column, header)
        cell = sheet.cell(1, column)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
        sheet.column_dimensions[get_column_letter(column)].width = widths[column - 1]
    sheet.row_dimensions[1].height = 30

    row_number = 2
    for group in document.groups:
        start_row = row_number
        if has_note_images and group.note_images:
            payload = json.dumps([p.excel_dict() for p in group.note_images], ensure_ascii=False, separators=(",", ":"))
            _write_text(sheet, start_row, len(headers), payload)
        for detail_row in group.detail_rows:
            values = {**group.base_values, **detail_row.values}
            for column, header in enumerate(headers, 1):
                if header not in document.headers:
                    continue
                if row_number == start_row or header in document.detail_headers:
                    _write_text(sheet, row_number, column, values.get(header, ""))
            if document.include_images and detail_row.image_placements:
                payload = json.dumps(
                    [item.excel_dict() for item in sorted(detail_row.image_placements, key=lambda item: (item.sequence_index, item.image_order))],
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                if len(payload) > 32767:
                    raise ExcelWriteError("IMAGE_CONFIG_TOO_LARGE", f"{group.key} 第 {detail_row.key} 行的图片配置超过 Excel 单元格上限。")
                sheet.cell(row_number, headers.index("图片配置") + 1, payload)
            detail_texts = [detail_row.values.get(header, "") for header in document.detail_headers]
            estimated = max(_line_estimate(text, 62) for text in detail_texts)
            sheet.row_dimensions[row_number].height = min(240, max(28, estimated * 16))
            row_number += 1
        end_row = row_number - 1
        if end_row > start_row:
            if has_note_images:
                sheet.merge_cells(start_row=start_row, start_column=len(headers), end_row=end_row, end_column=len(headers))
            for column, header in enumerate(headers, 1):
                if header in document.headers and header not in document.detail_headers:
                    sheet.merge_cells(start_row=start_row, start_column=column, end_row=end_row, end_column=column)

    for cells in sheet.iter_rows(min_row=2, max_row=max(2, row_number - 1), min_col=1, max_col=len(headers)):
        for cell in cells:
            cell.font = body_font
            cell.alignment = alignment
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
        verified = verification[sheet.title]
        if [verified.cell(1, index).value for index in range(1, len(headers) + 1)] != headers:
            raise RuntimeError("Excel 表头校验失败")
    finally:
        verification.close()
