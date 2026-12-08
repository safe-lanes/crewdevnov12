from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


ConfidenceLevel = Literal["high", "medium", "low", "unmapped"]
SheetRole = Literal["crew", "licenses", "trainings", "crew_wide", "ignore"]
LayoutType = Literal["tall", "wide"]
TransformType = Literal[
    "direct_copy",
    "split_surname",
    "split_given_name",
    "combine_space",
    "parse_date_dd_mmm_yyyy",
    "uppercase_trim",
]
MasterCategory = Literal[
    "vessels",
    "ranks",
    "nationalities",
    "trainings",
    "licenses",
    "manning_agents",
]


class MasterItem(BaseModel):
    code: str
    name: str
    aliases: List[str] = Field(default_factory=list)


class ClientMasterPack(BaseModel):
    vessels: List[MasterItem] = Field(default_factory=list)
    ranks: List[MasterItem] = Field(default_factory=list)
    nationalities: List[MasterItem] = Field(default_factory=list)
    trainings: List[MasterItem] = Field(default_factory=list)
    licenses: List[MasterItem] = Field(default_factory=list)
    manning_agents: List[MasterItem] = Field(default_factory=list)
    extra_masters: Dict[str, List[MasterItem]] = Field(default_factory=dict)


class ClientRecord(BaseModel):
    id: str
    name: str
    description: str = ""
    sail_template_filename: Optional[str] = None
    created_at: str
    updated_at: str


class CreateClientRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    description: str = ""


class ColumnMapping(BaseModel):
    target_field: str
    source_columns: List[str] = Field(default_factory=list)
    transform: TransformType = "direct_copy"
    confidence: ConfidenceLevel = "high"
    reason: str = ""


class WideColumnMapping(BaseModel):
    source_column: str
    category: Literal["licenses", "trainings"]
    sail_code: Optional[str] = None
    sail_name: Optional[str] = None
    date_field: Literal["expiry_date", "completion_date", "issue_date"] = "expiry_date"
    confidence: ConfidenceLevel = "medium"
    reason: str = ""


class SheetMapping(BaseModel):
    sheet_name: str
    role: SheetRole
    header_row: int = Field(1, ge=1)
    layout: LayoutType = "tall"
    column_mappings: List[ColumnMapping] = Field(default_factory=list)
    wide_columns: List[WideColumnMapping] = Field(default_factory=list)


class ValueMappingEntry(BaseModel):
    source_value: str
    sail_code: Optional[str] = None
    sail_name: Optional[str] = None
    target_category: Optional[Literal["licenses", "trainings"]] = None
    confidence: ConfidenceLevel = "unmapped"
    reason: str = ""


class ClientMappingProfile(BaseModel):
    client_id: str
    client_name: str
    header_fingerprint: str
    source_filename: str
    mapper_engine: str
    ai_model: Optional[str] = None
    reused_saved_profile: bool = False
    sheets: List[SheetMapping] = Field(default_factory=list)
    value_mappings: Dict[str, List[ValueMappingEntry]] = Field(
        default_factory=lambda: {
            "vessels": [],
            "ranks": [],
            "nationalities": [],
            "trainings": [],
            "licenses": [],
            "manning_agents": [],
        }
    )


class SheetInspection(BaseModel):
    sheet_name: str
    total_rows: int
    detected_header_row: int
    headers: List[str]
    preview_rows: List[List[str]]
    unique_samples: Dict[str, List[str]] = Field(default_factory=dict)


class FileInspection(BaseModel):
    filename: str
    file_path: str
    header_fingerprint: str
    sheets: List[SheetInspection]


class ValidationIssue(BaseModel):
    severity: Literal["error", "warning"]
    sheet: str
    row_number: int
    crew_id: str = ""
    field: str = ""
    message: str


class ConversionResult(BaseModel):
    job_id: str
    client_id: str
    source_filename: str
    total_crew: int
    total_licenses: int
    total_trainings: int
    rerouted_count: int = 0
    error_count: int
    warning_count: int
    issues: List[ValidationIssue] = Field(default_factory=list)
    sail_download_url: str
    report_download_url: str
    created_at: str
