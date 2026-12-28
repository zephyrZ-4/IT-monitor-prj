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
from .models import ConversionDocument


class ImageProcessingError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class LskyClient:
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
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError) as error:
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", f"图片上传失败：{error}") from error

        if not isinstance(payload, dict):
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", "图片上传失败：图床返回内容无效")
        data = payload.get("data")
        links = data.get("links") if isinstance(data, dict) else None
        url = links.get("url") if isinstance(links, dict) else None
        if not url and isinstance(data, dict):
            url = data.get("url")
        if payload.get("status") is not True or not isinstance(url, str) or not url.strip():
            message = payload.get("message") or "图床返回内容无效"
            raise ImageProcessingError("IMAGE_UPLOAD_FAILED", f"图片上传失败：{message}")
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
    urls: dict[str, str] = {}
    batch_id = secrets.token_hex(8)
    for index, media_part in enumerate(used_parts, 1):
        asset = inventory.assets.get(media_part)
        if asset is None:
            raise ImageProcessingError("IMAGE_RELATIONSHIP_INVALID", f"图片资源不存在：{media_part}")
        suffix = Path(asset.source_name).suffix.lower() or ".bin"
        urls[media_part] = uploader.upload(asset, f"procedure-{batch_id}-{index:04d}{suffix}")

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
    urls: dict[str, str] = {}
    batch_id = secrets.token_hex(8)
    prefix = "report" if document.kind == "report" else "procedure-v1"
    for index, media_part in enumerate(used_parts, 1):
        asset = assets.get(media_part)
        if asset is None:
            raise ImageProcessingError("IMAGE_RELATIONSHIP_INVALID", f"图片资源不存在：{media_part}")
        suffix = Path(asset.source_name).suffix.lower() or ".bin"
        urls[media_part] = uploader.upload(asset, f"{prefix}-{batch_id}-{index:04d}{suffix}")
    for placement in placements:
        placement.url = urls[placement.media_part]
    document.uploaded_asset_count = len(urls)
