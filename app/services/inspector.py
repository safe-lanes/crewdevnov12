from __future__ import annotations

import csv
import hashlib
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple
from openpyxl import load_workbook

from app.models.schemas import FileInspection, SheetInspection
from app.services.transforms import clean_str


PII_HEADER_HINTS = ("passport", "email", "phone", "mobile", "address", "bank", "account")


def _detect_header_row(raw_rows: List[List[str]]) -> int:
    """
    Scores the first 15 rows to locate the true column-header row
    (skips title banners, export timestamps, and blank spacer rows).
    Returns 1-based row index.
    """
    best_idx = 1
    best_score = -1.0
    for idx, row in enumerate(raw_rows[:15], start=1):
        non_empty = [c for c in row if c]
        if len(non_empty) < 2:
            continue
        unique_ratio = len(set(c.lower() for c in non_empty)) / len(non_empty)
        short_labels = sum(1 for c in non_empty if len(c) <= 40 and not re.fullmatch(r"[\d\-\/\.]+", c))
        score = len(non_empty) * 2.0 + short_labels * 1.5 + unique_ratio * 2.0
        # Slight preference for rows containing known maritime header words
        joined = " ".join(c.lower() for c in non_empty)
        if any(k in joined for k in ("crew", "emp", "rank", "name", "course", "license", "cert", "vessel")):
            score += 5.0
        if score > best_score:
            best_score = score
            best_idx = idx
    return best_idx


def _mask_pii_value(header: str, val: str) -> str:
    h = header.lower()
    if not val:
        return ""
    if any(k in h for k in PII_HEADER_HINTS):
        if len(val) <= 3:
            return "***"
        return val[:2] + "*" * (len(val) - 2)
    return val


def read_sheet_rows(file_path: Path, sheet_name: str, header_row: int) -> Tuple[List[str], List[Dict[str, Any]]]:
    """Reads all data rows beneath header_row (1-based) as dicts keyed by header name."""
    suffix = file_path.suffix.lower()
    if suffix == ".csv":
        with file_path.open("r", encoding="utf-8-sig", newline="") as f:
            all_rows = list(csv.reader(f))
        if not all_rows or header_row > len(all_rows):
            return [], []
        headers = [clean_str(c) or f"Column_{i+1}" for i, c in enumerate(all_rows[header_row - 1])]
        records = []
        for r_idx, raw in enumerate(all_rows[header_row:], start=header_row + 1):
            if not any(clean_str(c) for c in raw):
                continue
            rec = {headers[i]: (raw[i] if i < len(raw) else "") for i in range(len(headers))}
            rec["__row_number__"] = r_idx
            records.append(rec)
        return headers, records

    wb = load_workbook(file_path, data_only=True, read_only=True)
    try:
        ws = wb[sheet_name]
        rows_iter = ws.iter_rows(values_only=True)
        headers: List[str] = []
        records: List[Dict[str, Any]] = []
        for idx, row_vals in enumerate(rows_iter, start=1):
            if idx < header_row:
                continue
            if idx == header_row:
                headers = [clean_str(c) or f"Column_{i+1}" for i, c in enumerate(row_vals)]
                continue
            if not any(clean_str(c) for c in row_vals):
                continue
            rec = {headers[i]: (row_vals[i] if i < len(row_vals) else None) for i in range(len(headers))}
            rec["__row_number__"] = idx
            records.append(rec)
        return headers, records
    finally:
        wb.close()


def inspect_file(file_path: Path, original_filename: str) -> FileInspection:
    suffix = file_path.suffix.lower()
    sheets: List[SheetInspection] = []
    fingerprint_parts: List[str] = []

    if suffix == ".csv":
        with file_path.open("r", encoding="utf-8-sig", newline="") as f:
            all_rows = [[clean_str(c) for c in row] for row in csv.reader(f)]
        header_row = _detect_header_row(all_rows)
        headers = all_rows[header_row - 1] if all_rows and header_row <= len(all_rows) else []
        headers = [h or f"Column_{i+1}" for i, h in enumerate(headers)]
        data_rows = all_rows[header_row:]
        unique_samples: Dict[str, List[str]] = {}
        for col_idx, h in enumerate(headers):
            vals = []
            seen = set()
            for r in data_rows:
                v = r[col_idx] if col_idx < len(r) else ""
                if v and v not in seen:
                    seen.add(v)
                    vals.append(v)
                if len(vals) >= 40:
                    break
            unique_samples[h] = vals

        masked_preview = []
        for r in all_rows[:12]:
            masked_preview.append([
                _mask_pii_value(headers[i] if i < len(headers) else "", r[i])
                for i in range(len(r))
            ])
        sheets.append(
            SheetInspection(
                sheet_name="CSV",
                total_rows=len(data_rows),
                detected_header_row=header_row,
                headers=headers,
                preview_rows=masked_preview,
                unique_samples=unique_samples,
            )
        )
        fingerprint_parts.append("csv:" + "|".join(sorted(h.lower() for h in headers)))
    else:
        wb = load_workbook(file_path, data_only=True, read_only=True)
        try:
            for name in wb.sheetnames:
                ws = wb[name]
                raw_rows: List[List[str]] = []
                total_rows = 0
                for idx, row_vals in enumerate(ws.iter_rows(values_only=True), start=1):
                    total_rows = idx
                    if idx <= 15:
                        raw_rows.append([clean_str(c) for c in row_vals])
                header_row = _detect_header_row(raw_rows)
                headers_raw = raw_rows[header_row - 1] if raw_rows and header_row <= len(raw_rows) else []
                headers = [h or f"Column_{i+1}" for i, h in enumerate(headers_raw)]

                # Collect unique categorical values across full sheet
                _, data_records = read_sheet_rows(file_path, name, header_row)
                unique_samples = {}
                for h in headers:
                    vals = []
                    seen = set()
                    for rec in data_records:
                        v = clean_str(rec.get(h))
                        if v and v not in seen:
                            seen.add(v)
                            vals.append(v)
                        if len(vals) >= 50:
                            break
                    unique_samples[h] = vals

                masked_preview = []
                for r in raw_rows[:12]:
                    masked_preview.append([
                        _mask_pii_value(headers[i] if i < len(headers) else "", r[i])
                        for i in range(len(r))
                    ])

                sheets.append(
                    SheetInspection(
                        sheet_name=name,
                        total_rows=len(data_records),
                        detected_header_row=header_row,
                        headers=headers,
                        preview_rows=masked_preview,
                        unique_samples=unique_samples,
                    )
                )
                fingerprint_parts.append(f"{name.lower()}:" + "|".join(sorted(h.lower() for h in headers)))
        finally:
            wb.close()

    fp_raw = "||".join(sorted(fingerprint_parts))
    header_fingerprint = hashlib.sha256(fp_raw.encode("utf-8")).hexdigest()[:16]

    return FileInspection(
        filename=original_filename,
        file_path=str(file_path),
        header_fingerprint=header_fingerprint,
        sheets=sheets,
    )
