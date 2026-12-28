from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

from python.converters.procedure.models import ImagePlacement, ParseWarning


@dataclass
class TableDetailRow:
    key: str
    values: dict[str, str]
    image_placements: list[ImagePlacement] = field(default_factory=list)


@dataclass
class TableGroup:
    key: str
    name: str
    base_values: dict[str, str]
    detail_rows: list[TableDetailRow]
    note_images: list[ImagePlacement] = field(default_factory=list)


@dataclass
class TableConversionDocument:
    source_file_name: str
    kind: str
    headers: list[str]
    detail_headers: list[str]
    groups: list[TableGroup]
    include_images: bool = False
    uploaded_asset_count: int = 0
    warnings: list[ParseWarning] = field(default_factory=list)

    @property
    def row_count(self) -> int:
        return sum(len(group.detail_rows) for group in self.groups)

    @property
    def image_placement_count(self) -> int:
        return sum(
            len(group.note_images) + sum(len(row.image_placements) for row in group.detail_rows)
            for group in self.groups
        )

    def public_result(self, status: str) -> dict[str, Any]:
        result: dict[str, Any] = {
            "status": status,
            "fileName": self.source_file_name,
            "functionCount": len(self.groups),
            "stepCount": self.row_count,
            "rowLabel": "行实际结果" if self.kind in {"report", "report_v1"} else "行验证步骤",
            "previewHeaders": self.headers,
            "tablePreview": [
                {
                    "key": group.key,
                    "rows": [
                        {
                            **group.base_values,
                            **row.values,
                        }
                        for row in group.detail_rows
                    ],
                }
                for group in self.groups[:2]
            ],
        }
        if self.include_images:
            result["imagePlacementCount"] = self.image_placement_count
            result["uploadedAssetCount"] = self.uploaded_asset_count
        if self.warnings:
            result["warnings"] = [warning.to_public_dict() for warning in self.warnings]
        return result

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "TableConversionDocument":
        groups: list[TableGroup] = []
        for group_payload in payload["groups"]:
            rows: list[TableDetailRow] = []
            for row_payload in group_payload["detail_rows"]:
                placements = [ImagePlacement(**item) for item in row_payload.get("image_placements", [])]
                rows.append(TableDetailRow(row_payload["key"], dict(row_payload["values"]), placements))
            groups.append(TableGroup(
                key=group_payload["key"],
                name=group_payload["name"],
                base_values=dict(group_payload["base_values"]),
                detail_rows=rows,
                note_images=[ImagePlacement(**p) for p in group_payload.get("note_images", [])],
            ))
        return cls(
            source_file_name=payload["source_file_name"],
            kind=payload["kind"],
            headers=list(payload["headers"]),
            detail_headers=list(payload["detail_headers"]),
            groups=groups,
            include_images=bool(payload.get("include_images", False)),
            uploaded_asset_count=int(payload.get("uploaded_asset_count", 0)),
            warnings=[ParseWarning(**item) for item in payload.get("warnings", [])],
        )
