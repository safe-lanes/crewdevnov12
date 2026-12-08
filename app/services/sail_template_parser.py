from __future__ import annotations

import csv
import re
from pathlib import Path
from typing import Dict, List, Tuple
from openpyxl import load_workbook

from app.models.schemas import ClientMasterPack, MasterItem
from app.services.transforms import clean_str


def _is_truthy(val: str, default: bool = False) -> bool:
    v = clean_str(val).lower()
    if not v or v == "null":
        return default
    return v in ("true", "1", "yes", "t", "y")


def _clean_nullable(val: str) -> str:
    v = clean_str(val)
    return "" if v.lower() in ("null", "none", "n/a") else v


def _extract_paren_abbrevs(name: str) -> List[str]:
    return [m.strip() for m in re.findall(r"\(([A-Za-z0-9/\-]{2,12})\)", name) if m.strip()]


def parse_sail_master_csv(csv_path: Path, category: str) -> List[MasterItem]:
    """
    Parses SAIL master CSV exports:
    - master_licenses_dce (entry_id, name, short_code, description, officer_matrix_label, is_active, is_deleted)
    - adm_training_master_v2 (training_id, training_name, training_label, requirement_reference, is_deleted)
    - Generic CSVs with (code, name, aliases)
    """
    items: List[MasterItem] = []
    seen_codes = set()
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if _is_truthy(row.get("is_deleted", ""), default=False):
                continue
            if "is_active" in row and not _is_truthy(row.get("is_active", "True"), default=True):
                continue

            if "entry_id" in row or category == "licenses":
                code = _clean_nullable(row.get("entry_id") or row.get("code") or "")
                name = _clean_nullable(row.get("name") or row.get("license_name") or "")
                raw_aliases = [
                    _clean_nullable(row.get("short_code", "")),
                    _clean_nullable(row.get("officer_matrix_label", "")),
                    _clean_nullable(row.get("description", "")),
                ]
            elif "training_id" in row or category == "trainings":
                code = _clean_nullable(row.get("training_id") or row.get("code") or "")
                name = _clean_nullable(row.get("training_name") or row.get("name") or "")
                raw_aliases = [
                    _clean_nullable(row.get("training_label", "")),
                    _clean_nullable(row.get("requirement_reference", "")),
                ]
            else:
                code = _clean_nullable(row.get("code") or row.get("id") or "")
                name = _clean_nullable(row.get("name") or "")
                raw_aliases = [a.strip() for a in _clean_nullable(row.get("aliases", "")).split(",") if a.strip()]

            if not name:
                continue
            if not code:
                code = name
            if code in seen_codes:
                continue
            seen_codes.add(code)

            aliases: List[str] = []
            for a in [*raw_aliases, *_extract_paren_abbrevs(name)]:
                if a and a.lower() != name.lower() and a.lower() != code.lower() and a not in aliases:
                    aliases.append(a)

            items.append(MasterItem(code=code, name=name, aliases=aliases))
    return items


# Maps column headers in SAIL's "Instructions & Reference" sheet to ClientMasterPack fields
REFERENCE_HEADER_TO_FIELD: Dict[str, str] = {
    "company vessels": "vessels",
    "vessels": "vessels",
    "ranks": "ranks",
    "nationalities": "nationalities",
    "manning agents": "manning_agents",
    "training courses": "trainings",
    "trainings": "trainings",
    "courses": "trainings",
    "licenses": "licenses",
    "licenses & certificates": "licenses",
    "certificates": "licenses",
}

EXTRA_REFERENCE_HEADERS: Dict[str, str] = {
    "vessel types": "vessel_types",
    "countries": "countries",
    "languages": "languages",
    "genders": "genders",
    "english proficiency": "english_proficiency",
    "marital status": "marital_status",
    "current status": "current_status",
    "company or external": "company_or_external",
    "fit for duty": "fit_for_duty",
    "sign off reasons": "sign_off_reasons",
}


def parse_sail_template(template_path: Path) -> Tuple[ClientMasterPack, Dict[str, List[str]]]:
    """
    Parses a real SAIL Crew Import Template (.xlsx):
    - Auto-extracts all reference master lists from 'Instructions & Reference' (Page 1).
    - Returns (ClientMasterPack, sheet_headers_map).
    """
    wb = load_workbook(template_path, data_only=True, read_only=True)
    try:
        masters = ClientMasterPack()
        sheet_headers: Dict[str, List[str]] = {}

        # 1. Inspect data sheet headers
        for name in wb.sheetnames:
            if name == "Instructions & Reference":
                continue
            ws = wb[name]
            first_row = next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ())
            headers = [clean_str(c) for c in first_row if clean_str(c)]
            if headers:
                sheet_headers[name] = headers

        # 2. Extract master lists from Page 1 ('Instructions & Reference' or first sheet)
        ref_sheet_name = "Instructions & Reference" if "Instructions & Reference" in wb.sheetnames else wb.sheetnames[0]
        ws_ref = wb[ref_sheet_name]

        all_rows = list(ws_ref.iter_rows(values_only=True))
        # Find the row where reference table headers start (row 26 in SuperEco template)
        ref_header_row_idx = None
        for idx, row in enumerate(all_rows[:50]):
            lowered = {clean_str(c).lower() for c in row if clean_str(c)}
            if {"ranks", "nationalities"} & lowered and len(lowered) >= 4:
                ref_header_row_idx = idx
                break

        if ref_header_row_idx is not None:
            header_row = all_rows[ref_header_row_idx]
            for col_idx, raw_hdr in enumerate(header_row):
                hdr = clean_str(raw_hdr)
                if not hdr:
                    continue
                hdr_l = hdr.lower()
                values: List[str] = []
                seen = set()
                for data_row in all_rows[ref_header_row_idx + 1 :]:
                    val = clean_str(data_row[col_idx]) if col_idx < len(data_row) else ""
                    if val and val not in seen:
                        seen.add(val)
                        values.append(val)

                items = [MasterItem(code=v, name=v, aliases=[]) for v in values]

                if hdr_l in REFERENCE_HEADER_TO_FIELD:
                    field_name = REFERENCE_HEADER_TO_FIELD[hdr_l]
                    setattr(masters, field_name, items)
                elif hdr_l in EXTRA_REFERENCE_HEADERS:
                    masters.extra_masters[EXTRA_REFERENCE_HEADERS[hdr_l]] = items
                elif col_idx >= 1 and items:
                    # Capture any future custom master columns automatically
                    key = hdr_l.replace(" ", "_").replace("&", "and")
                    masters.extra_masters[key] = items

        return masters, sheet_headers
    finally:
        wb.close()
