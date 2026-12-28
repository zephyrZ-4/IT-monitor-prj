import base64
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from docx import Document
from openpyxl import load_workbook

from python.converters.procedure.excel_writer import write_xlsx
from python.converters.procedure.lsky import upload_table_document_images
from python.converters.procedure.models import ConversionDocument, CriterionNote, ValidationFunction
from python.converters.table.excel_writer import write_table_xlsx
from python.converters.table.models import TableConversionDocument
from python.converters.table.parser import PROCEDURE_HEADERS, REPORT_HEADERS, parse_table_document


class NotesTest(unittest.TestCase):
    def test_legacy_text(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / 'legacy.xlsx'
            function = ValidationFunction('1', 'F', 'ID', [], [], [], [], '', '', [], notes=[CriterionNote(1, '注：xx')])
            write_xlsx(ConversionDocument('a.docx', [function]), out)
            self.assertEqual(load_workbook(out).active['J2'].value, '注：xx')

    def test_table_versions(self):
        for kind in ('procedure_v1', 'procedure_split_thought', 'report', 'report_v1'):
            for images in (False, True):
                with self.subTest(kind=kind, images=images), tempfile.TemporaryDirectory() as folder:
                    self.convert(Path(folder), kind, images)

    def convert(self, folder, kind, images):
        report = kind.startswith('report')
        result = '实际结果' if report else '期望结果'
        note = '实际结果附注' if report else '合格判据附注'
        headers = REPORT_HEADERS if report else PROCEDURE_HEADERS
        source = folder / 'input.docx'
        doc = Document()
        table = doc.add_table(rows=len(headers), cols=2)
        png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a52cAAAAASUVORK5CYII=')
        for row, header in zip(table.rows, headers):
            label, value = row.cells
            label.text = header
            value.text = 'test'
            if header == '验证步骤':
                value.text = '1) 上电'
                value.add_paragraph('注：说明')
                value.add_paragraph('2) 复位')
            if header == result:
                value.text = '1) OK'
                last = value.add_paragraph('2) 通过')
                if kind.endswith('_v1'):
                    last.add_run().add_picture(io.BytesIO(png))
                    last.add_run('\n注：xx')
                else:
                    value.add_paragraph().add_run().add_picture(io.BytesIO(png))
                    value.add_paragraph('注：xx')
                value.add_paragraph('补充说明')
                value.add_paragraph().add_run().add_picture(io.BytesIO(png))
                value.add_paragraph('注: yy')
        doc.save(source)
        data = TableConversionDocument.from_dict(parse_table_document(source, kind, images).to_dict())
        self.assertEqual(data.row_count, 2)
        self.assertEqual(data.image_placement_count, 2 if images else 0)
        client = Mock()
        client.upload.return_value = 'https://example.invalid/1.png'
        upload_table_document_images(source, data, client)
        self.assertEqual(client.upload.call_count, int(images))
        out = folder / 'output.xlsx'
        write_table_xlsx(data, out)
        columns, first, last = list(load_workbook(out).active.values)
        self.assertEqual(first[columns.index(note)], '注：xx\n补充说明\n\n注: yy')
        self.assertNotIn('注', last[columns.index(result)])
        if not report:
            self.assertEqual(first[columns.index('验证步骤附注')], '注：说明')
        if images:
            config, = json.loads(first[columns.index('附注图片配置')])
            self.assertEqual((config['noteIndex'], config['afterTextIndex']), (1, 2))
            self.assertEqual(config['url'], client.upload.return_value)
            self.assertEqual(len(json.loads(last[columns.index('图片配置')])), 1)
