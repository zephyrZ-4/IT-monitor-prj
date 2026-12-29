from __future__ import annotations

import argparse
import json
import sys
import zipfile
from pathlib import Path

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
    from python.converters.procedure.excel_writer import ExcelWriteError, write_xlsx
    from python.converters.procedure.lsky import ImageProcessingError, upload_document_images
    from python.converters.procedure.models import ConversionDocument
    from python.converters.procedure.parser import ParseStopped, apply_copy_all, parse_docx
    from python.converters.table.excel_writer import write_table_xlsx
    from python.converters.table.parser import TableParseStopped, parse_table_document, write_split_thought_word
    from python.converters.procedure.lsky import upload_table_document_images
else:
    from .excel_writer import ExcelWriteError, write_xlsx
    from .lsky import ImageProcessingError, upload_document_images
    from .models import ConversionDocument
    from .parser import ParseStopped, apply_copy_all, parse_docx
    from python.converters.table.excel_writer import write_table_xlsx
    from python.converters.table.parser import TableParseStopped, parse_table_document, write_split_thought_word
    from .lsky import upload_table_document_images


def emit(payload: dict, exit_code: int = 0) -> None:
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    raise SystemExit(exit_code)


def validate_docx(path: Path) -> None:
    if not zipfile.is_zipfile(path):
        raise ValueError("无法打开该 Word 文件。请用 Word 另存为未加密的 DOCX 文件后重试。")
    with zipfile.ZipFile(path) as package:
        names = set(package.namelist())
        if "word/document.xml" not in names or "[Content_Types].xml" not in names:
            raise ValueError("文件缺少 Word 文档主体，可能不是有效的 DOCX。")
        compressed = sum(max(info.compress_size, 1) for info in package.infolist())
        uncompressed = sum(info.file_size for info in package.infolist())
        if uncompressed > 250 * 1024 * 1024 or uncompressed / compressed > 120:
            raise ValueError("文档解压后超过 250 MB 或压缩比过高，请拆分文档后重试。")


def convert(args: argparse.Namespace) -> None:
    source = Path(args.input).resolve()
    output = Path(args.output).resolve()
    intermediate = Path(args.intermediate).resolve()
    try:
        validate_docx(source)
        document = parse_docx(source, include_images=args.include_images)
        intermediate.parent.mkdir(parents=True, exist_ok=True)
        intermediate.write_text(json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        if document.pending_criteria:
            emit(document.public_result("needs_confirmation"), 3)
        if document.include_images:
            upload_document_images(source, document)
            intermediate.write_text(json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        write_xlsx(document, output)
        emit(document.public_result("success"))
    except ParseStopped as error:
        emit({"status": "error", "message": "文档结构无法可靠解析。", "warnings": [item.to_public_dict() for item in error.warnings]}, 2)
    except (ValueError, zipfile.BadZipFile) as error:
        emit({"status": "error", "message": str(error), "warnings": [{"code": "INVALID_DOCX", "message": str(error)}]}, 2)
    except ImageProcessingError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except ExcelWriteError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except Exception as error:
        print(f"unexpected conversion error: {error!r}", file=sys.stderr)
        emit({"status": "error", "message": "转换过程中发生内部错误。", "warnings": [{"code": "INTERNAL_ERROR", "message": "转换过程中发生内部错误。"}]}, 1)


def finalize(args: argparse.Namespace) -> None:
    intermediate = Path(args.intermediate).resolve()
    output = Path(args.output).resolve()
    try:
        payload = json.loads(intermediate.read_text(encoding="utf-8"))
        document = ConversionDocument.from_dict(payload)
        apply_copy_all(document)
        if document.include_images:
            if not args.input:
                raise ImageProcessingError("IMAGE_RELATIONSHIP_INVALID", "确认图片转换时缺少原始 Word 文件。")
            upload_document_images(Path(args.input).resolve(), document)
        intermediate.write_text(json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        write_xlsx(document, output)
        emit(document.public_result("success"))
    except ImageProcessingError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except ExcelWriteError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except Exception as error:
        print(f"unexpected finalization error: {error!r}", file=sys.stderr)
        emit({"status": "error", "message": "确认结果生成失败。", "warnings": [{"code": "FINALIZE_ERROR", "message": "确认结果生成失败。"}]}, 1)


def convert_table(args: argparse.Namespace) -> None:
    source = Path(args.input).resolve()
    output = Path(args.output).resolve()
    intermediate = Path(args.intermediate).resolve()
    try:
        validate_docx(source)
        document = parse_table_document(source, args.kind, include_images=args.include_images)
        intermediate.parent.mkdir(parents=True, exist_ok=True)
        intermediate.write_text(json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        if document.include_images:
            upload_table_document_images(source, document)
            intermediate.write_text(json.dumps(document.to_dict(), ensure_ascii=False, indent=2), encoding="utf-8")
        write_table_xlsx(document, output)
        if args.kind == "procedure_split_thought" and args.word_output:
            write_split_thought_word(source, Path(args.word_output).resolve())
        emit(document.public_result("success"))
    except TableParseStopped as error:
        emit({"status": "error", "message": "文档表格无法可靠解析。", "warnings": [item.to_public_dict() for item in error.warnings]}, 2)
    except (ValueError, zipfile.BadZipFile) as error:
        emit({"status": "error", "message": str(error), "warnings": [{"code": "INVALID_WORD", "message": str(error)}]}, 2)
    except ImageProcessingError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except ExcelWriteError as error:
        emit({"status": "error", "message": error.message, "warnings": [{"code": error.code, "message": error.message}]}, 2)
    except Exception as error:
        print(f"unexpected table conversion error: {error!r}", file=sys.stderr)
        emit({"status": "error", "message": "转换过程中发生内部错误。", "warnings": [{"code": "INTERNAL_ERROR", "message": "转换过程中发生内部错误。"}]}, 1)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="验证规程 DOCX 转 XLSX")
    subparsers = parser.add_subparsers(dest="command", required=True)
    convert_parser = subparsers.add_parser("convert")
    convert_parser.add_argument("--input", required=True)
    convert_parser.add_argument("--output", required=True)
    convert_parser.add_argument("--intermediate", required=True)
    convert_parser.add_argument("--include-images", action="store_true")
    convert_parser.set_defaults(handler=convert)
    finalize_parser = subparsers.add_parser("finalize")
    finalize_parser.add_argument("--output", required=True)
    finalize_parser.add_argument("--intermediate", required=True)
    finalize_parser.add_argument("--input")
    finalize_parser.set_defaults(handler=finalize)
    table_parser = subparsers.add_parser("convert-table")
    table_parser.add_argument("--kind", required=True, choices=["procedure_v1", "procedure_split_thought", "report", "report_v1"])
    table_parser.add_argument("--input", required=True)
    table_parser.add_argument("--output", required=True)
    table_parser.add_argument("--intermediate", required=True)
    table_parser.add_argument("--word-output")
    table_parser.add_argument("--include-images", action="store_true")
    table_parser.set_defaults(handler=convert_table)
    return parser


if __name__ == "__main__":
    parsed = build_parser().parse_args()
    parsed.handler(parsed)
