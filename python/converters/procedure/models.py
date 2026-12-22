from __future__ import annotations

from dataclasses import asdict, dataclass, field, replace
from typing import Any


@dataclass
class ParseWarning:
    code: str
    message: str
    function_name: str = ""
    source_text: str = ""

    def to_public_dict(self) -> dict[str, str]:
        result = {"code": self.code, "message": self.message}
        if self.function_name:
            result["functionName"] = self.function_name
        if self.source_text:
            result["sourceText"] = self.source_text
        return result


@dataclass
class ImagePlacement:
    placement_id: str
    function_number: str
    function_name: str
    area: str
    step_key: str
    criterion_index: int | None
    sequence_index: int
    after_text_index: int
    preceding_text: str
    subheading: str
    image_order: int
    caption: str
    media_part: str
    note_index: int | None = None
    url: str = ""

    def excel_dict(self) -> dict[str, Any]:
        result = {
            "schemaVersion": 1,
            "id": self.placement_id,
            "area": self.area,
            "step": self.step_key,
            "criterionIndex": self.criterion_index,
            "sequence": self.sequence_index,
            "afterTextIndex": self.after_text_index,
            "precedingText": self.preceding_text,
            "subheading": self.subheading,
            "order": self.image_order,
            "caption": self.caption,
            "url": self.url,
        }
        if self.note_index is not None:
            result["noteIndex"] = self.note_index
        return result

    def for_step(self, step_key: str, criterion_index: int | None = None) -> "ImagePlacement":
        return replace(
            self,
            placement_id=f"{self.placement_id}-{step_key}",
            step_key=step_key,
            criterion_index=criterion_index,
        )


@dataclass
class PendingCriterion:
    id: str
    text: str
    candidate_steps: list[str]
    function_name: str
    image_placements: list[ImagePlacement] = field(default_factory=list)

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "text": self.text,
            "candidateSteps": self.candidate_steps,
            "functionName": self.function_name,
        }


@dataclass
class Step:
    key: str
    display_number: str
    parent_key: str | None
    body: str
    criteria: list[str] = field(default_factory=list)
    image_placements: list[ImagePlacement] = field(default_factory=list)

    @property
    def display_text(self) -> str:
        return f"{self.display_number}:{self.body}" if self.body else f"{self.display_number}:"


@dataclass
class CriterionNote:
    index: int
    text: str
    image_placements: list[ImagePlacement] = field(default_factory=list)


@dataclass
class ValidationFunction:
    source_number: str
    name: str
    procedure_id: str
    requirements: list[str]
    case_ids: list[str]
    test_cases: list[str]
    config_files: list[str]
    objective: str
    description: str
    steps: list[Step]
    pending_criteria: list[PendingCriterion] = field(default_factory=list)
    notes: list[CriterionNote] = field(default_factory=list)

    def preview_dict(self) -> dict[str, Any]:
        return {
            "functionNumber": self.source_number,
            "functionName": self.name,
            "procedureId": self.procedure_id,
            "requirements": "\n".join(self.requirements),
            "caseIds": "\n".join(self.case_ids),
            "testCases": "\n".join(self.test_cases),
            "configFiles": "\n".join(self.config_files),
            "objective": self.objective,
            "description": self.description,
            "rows": [
                {
                    "stepKey": step.key,
                    "step": step.display_text,
                    "criterion": "\n".join(step.criteria),
                }
                for step in self.steps
            ],
        }


@dataclass
class ConversionDocument:
    source_file_name: str
    functions: list[ValidationFunction]
    include_images: bool = False
    uploaded_asset_count: int = 0

    @property
    def step_count(self) -> int:
        return sum(len(item.steps) for item in self.functions)

    @property
    def pending_criteria(self) -> list[PendingCriterion]:
        return [criterion for item in self.functions for criterion in item.pending_criteria]

    @property
    def image_placement_count(self) -> int:
        return (
            sum(len(step.image_placements) for item in self.functions for step in item.steps)
            + sum(len(criterion.image_placements) for item in self.functions for criterion in item.pending_criteria)
            + sum(len(note.image_placements) for item in self.functions for note in item.notes)
        )

    def public_result(self, status: str) -> dict[str, Any]:
        result = {
            "status": status,
            "fileName": self.source_file_name,
            "functionCount": len(self.functions),
            "stepCount": self.step_count,
            "preview": [item.preview_dict() for item in self.functions[:2]],
            "pendingCriteria": [item.to_public_dict() for item in self.pending_criteria],
        }
        if self.include_images:
            result["imagePlacementCount"] = self.image_placement_count
            result["uploadedAssetCount"] = self.uploaded_asset_count
        return result

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "ConversionDocument":
        functions: list[ValidationFunction] = []
        for function_payload in payload["functions"]:
            raw_function = dict(function_payload)
            steps = []
            for step_payload in raw_function.pop("steps"):
                raw_step = dict(step_payload)
                placements = [ImagePlacement(**item) for item in raw_step.pop("image_placements", [])]
                steps.append(Step(**raw_step, image_placements=placements))
            pending = []
            for pending_payload in raw_function.pop("pending_criteria", []):
                raw_pending = dict(pending_payload)
                placements = [ImagePlacement(**item) for item in raw_pending.pop("image_placements", [])]
                pending.append(PendingCriterion(**raw_pending, image_placements=placements))
            notes = []
            for note_payload in raw_function.pop("notes", []):
                raw_note = dict(note_payload)
                placements = [ImagePlacement(**item) for item in raw_note.pop("image_placements", [])]
                notes.append(CriterionNote(**raw_note, image_placements=placements))
            functions.append(ValidationFunction(**raw_function, steps=steps, pending_criteria=pending, notes=notes))
        return cls(
            source_file_name=payload["source_file_name"],
            functions=functions,
            include_images=bool(payload.get("include_images", False)),
            uploaded_asset_count=int(payload.get("uploaded_asset_count", 0)),
        )
