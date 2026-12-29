from __future__ import annotations

import json
import mimetypes
import os
import secrets
import urllib.error
import urllib.request
from pathlib import Path

from docx import Document

from .images import ImageAssetSource, extract_image_assets, extract_image_inventory
from .upload_queue import Throttled, retry_seconds, transfer, queued_upload
from .models import ConversionDocument


class ImageProcessingError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class LskyClient:
    queued_upload = queued_upload

    def __init__(self, base_url: str, token: str, timeout_seconds: float = 30.0):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout_seconds = timeout_seconds

    @classmethod
    def from_environment(cls) -> "LskyClient":
        base_url = os.environ.get("LSKY_BASE_URL", "").strip()
        token = os.environ.get("LSKY_API_TOKEN", "").strip()
        if not base_url or not token:
            raise ImageProcessingError("IMAGE_SERVICE_NOT_CONFIGURED", "图片解析已开启，但内网图床尚未配置，请联系管理员。")
        raw_timeout = os.environ.get("LSKY_UPLOAD_TIMEOUT_MS", "30000")
        try:
            timeout_seconds = max(1.0, int(raw_timeout) / 1000)
        except ValueError:
            timeout_seconds = 30.0
        return cls(base_url, token, timeout_seconds)

    def upload(self, asset: ImageAssetSource, upload_name: str) -> str:
        boundary = "----word-to-excel-" + secrets.token_hex(12)
        content_type = asset.content_type or mimetypes.guess_type(asset.source_name)[0] or "application/octet-stream"
        prefix = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{upload_name}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8")
        body = prefix + asset.data + f"\r\n--{boundary}--\r\n".encode("ascii")
        request = urllib.request.Request(
            f"{self.base_url}/api/v1/upload",
            data=body,
            method="POST",
            headers={
                "Accept": "application/json",
                "Authorization": f"Bearer {self.token}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                raise Throttled(retry_seconds(exc.headers.get("Retry-After"))) from exc
            reason = {401: "图床凭证已失效，请联系管理员更新。",
                      403: "当前图床账号没有上传权限，请联系管理员。",
                      413: "单张图片超过图床限制，请压缩这张图片后重试。",
                      507: "图床空间不足，请联系管理员释放空间。"}.get(exc.code, "图床服务暂时不可用，请稍后重试。")
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", reason) from exc
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError) as error:
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", "暂时无法连接图床，请稍后重新提交，或关闭图片解析仅转换文字。") from error

        if not isinstance(payload, dict):
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", "图床没有返回可用的图片地址，请联系管理员核对图床配置。")
        data = payload.get("data")
        links = data.get("links") if isinstance(data, dict) else None
        url = links.get("url") if isinstance(links, dict) else None
        if not url and isinstance(data, dict):
            url = data.get("url")
        if payload.get("status") is not True or not isinstance(url, str) or not url.strip():
            message = payload.get("message") or "图床返回内容无效"
            if any(word in str(message).lower() for word in ("每分钟", "too many requests", "请求过于频繁", "每分钟内")):
                raise Throttled(60)
            if "大小超" in str(message):
                hint = f"该图片约 {len(asset.data)/1048576:.2f} MB，超出图床单张限制。请压缩图片或关闭图片解析后重试。"
            elif "空间不足" in str(message) or "容量不足" in str(message):
                hint = "图床账号空间不足，请联系管理员释放空间或扩容。"
            elif "最多可以上传" in str(message):
                hint = f"图床账号已达到周期额度（{message}）。请等额度恢复后再提交。"
            elif "验证" in str(message) or "账号" in str(message):
                hint = "图床账号暂不可用，请联系管理员检查账号状态。"
            else:
                hint = "图床未接受图片，请检查图片格式或联系管理员核对图床配置。"
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", hint)
        return url.strip()


def upload_document_images(source: Path, document: ConversionDocument, client: LskyClient | None = None) -> None:
    placements = [placement for function in document.functions for step in function.steps for placement in step.image_placements]
    placements.extend(
        placement
        for function in document.functions
        for note in function.notes
        for placement in note.image_placements
    )
    used_parts = list(dict.fromkeys(placement.media_part for placement in placements))
    if not used_parts:
        document.uploaded_asset_count = 0
        return

    inventory = extract_image_inventory(Document(source))
    uploader = client or LskyClient.from_environment()
    batch_id = secrets.token_hex(8)
    urls = transfer(uploader, used_parts, inventory.assets,
                    lambda index, suffix: f"procedure-{batch_id}-{index:04d}{suffix}", ImageProcessingError)
    for placement in placements:
        placement.url = urls[placement.media_part]
    document.uploaded_asset_count = len(urls)


def upload_table_document_images(source: Path, document, client: LskyClient | None = None) -> None:
    from python.converters.table.word import open_word_document

    placements = [
        placement
        for group in document.groups
        for collection in [group.note_images, *(row.image_placements for row in group.detail_rows)]
        for placement in collection
    ]
    used_parts = list(dict.fromkeys(placement.media_part for placement in placements))
    if not used_parts:
        document.uploaded_asset_count = 0
        return

    assets = extract_image_assets(open_word_document(source))
    uploader = client or LskyClient.from_environment()
    batch_id = secrets.token_hex(8)
    prefix = "report" if document.kind == "report" else "procedure-v1"
    urls = transfer(uploader, used_parts, assets,
                    lambda index, suffix: f"{prefix}-{batch_id}-{index:04d}{suffix}", ImageProcessingError)
    for placement in placements:
        placement.url = urls[placement.media_part]
    document.uploaded_asset_count = len(urls)
