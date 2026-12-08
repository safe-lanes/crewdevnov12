from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

from app.db import store
from app.models.schemas import (
    ClientMappingProfile,
    ClientMasterPack,
    ConversionResult,
    MasterItem,
    SheetMapping,
    ValidationIssue,
)
from app.services.inspector import read_sheet_rows
from app.services.sample_generator import TEMPLATE_PATH, ensure_sample_files
from app.services.transforms import apply_transform, clean_str, parse_date_dd_mmm_yyyy

OUTPUT_DIR = Path("generated_artifacts")


def _master_lookup(items: List[MasterItem]) -> Dict[str, str]:
    return {m.code: m.name for m in items}


def _value_map_lookup(
    profile: ClientMappingProfile, category: str
) -> Dict[str, Tuple[Optional[str], Optional[str], Optional[str]]]:
    entries = profile.value_mappings.get(category, [])
    return {
        e.source_value.strip().lower(): (e.sail_code, e.sail_name, e.target_category)
        for e in entries
    }


def _extract_field(
    row: Dict,
    sheet_map: SheetMapping,
    target_field: str,
    issues: List[ValidationIssue],
    row_num: int,
    crew_id: str,
) -> str:
    cm = next((c for c in sheet_map.column_mappings if c.target_field == target_field), None)
    if not cm or not cm.source_columns:
        return ""
    raw_vals = [row.get(col) for col in cm.source_columns]
    val, err = apply_transform(cm.transform, raw_vals)
    if err:
        issues.append(
            ValidationIssue(
                severity="error",
                sheet=sheet_map.sheet_name,
                row_number=row_num,
                crew_id=crew_id,
                field=target_field,
                message=err,
            )
        )
    return val


def _resolve_master(
    raw_val: str,
    category: str,
    vmap: Dict[str, Tuple[Optional[str], Optional[str], Optional[str]]],
    valid_masters: Dict[str, str],
    issues: List[ValidationIssue],
    sheet_name: str,
    row_num: int,
    crew_id: str,
    required: bool = False,
) -> Tuple[str, str]:
    if not raw_val:
        if required:
            issues.append(
                ValidationIssue(
                    severity="error",
                    sheet=sheet_name,
                    row_number=row_num,
                    crew_id=crew_id,
                    field=category,
                    message=f"Missing required {category} value",
                )
            )
        return "", ""

    if not valid_masters:
        # No SAIL master list loaded yet for this category (e.g. Trainings/Licenses to be added later): pass through
        issues.append(
            ValidationIssue(
                severity="warning",
                sheet=sheet_name,
                row_number=row_num,
                crew_id=crew_id,
                field=category,
                message=f"No SAIL {category} master list loaded yet — passed through '{raw_val}' as-is",
            )
        )
        return raw_val.strip(), raw_val.strip()

    hit = vmap.get(raw_val.strip().lower())
    if hit and hit[0] and hit[0] in valid_masters:
        return hit[0], valid_masters[hit[0]]

    # Also allow direct match if raw_val is already an exact SAIL code in this client's masters
    if raw_val.strip() in valid_masters:
        code = raw_val.strip()
        return code, valid_masters[code]

    issues.append(
        ValidationIssue(
            severity="error" if required else "warning",
            sheet=sheet_name,
            row_number=row_num,
            crew_id=crew_id,
            field=category,
            message=f"Unmapped {category} value '{raw_val}' — not found in this client's SAIL masters",
        )
    )
    return "", raw_val


def _sanitize_ref_part(text: str) -> str:
    cleaned = re.sub(r'\s*[/\\:*?"<>|]\s*', "_", text.strip())
    return cleaned


def _clear_example_row_2(ws) -> None:
    for c in range(1, ws.max_column + 1):
        ws.cell(row=2, column=c).value = None


def _clear_all_template_example_rows(wb) -> None:
    """Removes the dummy example row (Row 2) from EVERY data sheet in the SAIL template."""
    for name in wb.sheetnames:
        if name == "Instructions & Reference":
            continue
        _clear_example_row_2(wb[name])


def _write_real_sail_template(wb, crew_rows: List[List[str]], license_rows: List[List[str]], training_rows: List[List[str]]) -> None:
    """
    Populates a real 14-sheet SAIL Crew Import Template (e.g. SuperEco):
    - Clears Row 2 (example Rajesh Sharma row) in ALL 13 data sheets.
    - Writes Crew Details, Travel Documents (Passport/Seaman Book), Licenses & Certificates, and Training Courses
      starting at Row 2, generating SAIL's exact Attachment Ref pattern (e.g. EMP-001-L1_COC Deck).
    """
    _clear_all_template_example_rows(wb)

    # 1. Crew Details
    ws_crew = wb["Crew Details"]
    crew_hdr_idx = {clean_str(ws_crew.cell(1, c).value): c for c in range(1, ws_crew.max_column + 1)}

    travel_doc_rows: List[List[str]] = []
    for idx, r in enumerate(crew_rows, start=2):
        # r = [crew_id, surname, given_name, rank_code, rank_name, nat, dob, passport, seaman_book, vessel_code, vessel_name, sign_on, relief, agent]
        crew_id, surname, given_name, _rc, rank_name, nat, dob, passport, seaman_book, _vc, _vn, sign_on, _rel, agent = r
        col_values = {
            "Employee ID": crew_id,
            "First Name": given_name or surname,
            "Last Name / Family Name": surname,
            "Date of Birth": dob,
            "Nationality": nat,
            "Present Rank / Designation": rank_name,
            "Current Status": "Active",
            "Manning Agent": agent,
            "Date of Recruitment": sign_on,
        }
        for hdr, val in col_values.items():
            c_idx = crew_hdr_idx.get(hdr)
            if c_idx and val:
                ws_crew.cell(row=idx, column=c_idx).value = val

        if passport:
            travel_doc_rows.append([crew_id, "Passport", passport, "", "", ""])
        if seaman_book:
            travel_doc_rows.append([crew_id, "Seaman Book", seaman_book, "", "", ""])

    # 2. Travel Documents
    if "Travel Documents" in wb.sheetnames and travel_doc_rows:
        ws_doc = wb["Travel Documents"]
        _clear_example_row_2(ws_doc)
        doc_counts: Dict[str, int] = {}
        for idx, drow in enumerate(travel_doc_rows, start=2):
            cid, doc_name, doc_no, issue_dt, exp_dt, auth = drow
            doc_counts[cid] = doc_counts.get(cid, 0) + 1
            att_ref = f"{_sanitize_ref_part(cid)}-D{doc_counts[cid]}_{_sanitize_ref_part(doc_name)}"
            for col_i, val in enumerate([cid, doc_name, doc_no, issue_dt, exp_dt, auth, att_ref], start=1):
                ws_doc.cell(row=idx, column=col_i).value = val

    # 3. Licenses & Certificates
    if "Licenses & Certificates" in wb.sheetnames:
        ws_lic = wb["Licenses & Certificates"]
        _clear_example_row_2(ws_lic)
        lic_counts: Dict[str, int] = {}
        for idx, lrow in enumerate(license_rows, start=2):
            # lrow = [crew_id, lic_code, lic_name, lic_no, issue_dt, expiry_dt, authority]
            cid, _lcode, lic_name, lic_no, issue_dt, expiry_dt, authority = lrow
            lic_counts[cid] = lic_counts.get(cid, 0) + 1
            att_ref = f"{_sanitize_ref_part(cid)}-L{lic_counts[cid]}_{_sanitize_ref_part(lic_name)}"
            for col_i, val in enumerate([cid, lic_name, lic_no, authority, issue_dt, expiry_dt, att_ref], start=1):
                ws_lic.cell(row=idx, column=col_i).value = val

    # 4. Training Courses
    if "Training Courses" in wb.sheetnames:
        ws_trn = wb["Training Courses"]
        _clear_example_row_2(ws_trn)
        trn_counts: Dict[str, int] = {}
        for idx, trow in enumerate(training_rows, start=2):
            # trow = [crew_id, trn_code, trn_name, cert_no, comp_dt, expiry_dt, center]
            cid, _tcode, trn_name, cert_no, comp_dt, expiry_dt, center = trow
            trn_counts[cid] = trn_counts.get(cid, 0) + 1
            att_ref = f"{_sanitize_ref_part(cid)}-T{trn_counts[cid]}_{_sanitize_ref_part(trn_name)}"
            for col_i, val in enumerate([cid, trn_name, cert_no, center, comp_dt, expiry_dt, att_ref], start=1):
                ws_trn.cell(row=idx, column=col_i).value = val


def _write_exception_report(report_path: Path, issues: List[ValidationIssue]) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "Exceptions"
    headers = ["Severity", "Source Sheet", "Row #", "Crew ID", "Field", "Message"]
    ws.append(headers)
    fill = PatternFill(start_color="B91C1C", end_color="B91C1C", fill_type="solid")
    font = Font(color="FFFFFF", bold=True, size=10)
    for idx in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=idx)
        c.fill = fill
        c.font = font
        c.alignment = Alignment(horizontal="center")

    err_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
    warn_fill = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")

    for issue in issues:
        ws.append([
            issue.severity.upper(),
            issue.sheet,
            issue.row_number,
            issue.crew_id,
            issue.field,
            issue.message,
        ])
        r = ws.max_row
        row_fill = err_fill if issue.severity == "error" else warn_fill
        ws.cell(row=r, column=1).fill = row_fill

    for col_letter, width in [("A", 12), ("B", 20), ("C", 10), ("D", 14), ("E", 18), ("F", 64)]:
        ws.column_dimensions[col_letter].width = width
    ws.freeze_panes = "A2"
    wb.save(report_path)


def convert_and_export(
    file_path: Path,
    source_filename: str,
    profile: ClientMappingProfile,
    masters: ClientMasterPack,
) -> ConversionResult:
    ensure_sample_files()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    valid_vessels = _master_lookup(masters.vessels)
    valid_ranks = _master_lookup(masters.ranks)
    valid_nats = _master_lookup(masters.nationalities)
    valid_trns = _master_lookup(masters.trainings)
    valid_lics = _master_lookup(masters.licenses)
    valid_agents = _master_lookup(masters.manning_agents)

    vmap_vessels = _value_map_lookup(profile, "vessels")
    vmap_ranks = _value_map_lookup(profile, "ranks")
    vmap_nats = _value_map_lookup(profile, "nationalities")
    vmap_trns = _value_map_lookup(profile, "trainings")
    vmap_lics = _value_map_lookup(profile, "licenses")
    vmap_agents = _value_map_lookup(profile, "manning_agents")

    issues: List[ValidationIssue] = []
    crew_rows: List[List[str]] = []
    license_rows: List[List[str]] = []
    training_rows: List[List[str]] = []
    rerouted_count = 0
    seen_crew_ids = set()

    for sm in profile.sheets:
        if sm.role == "ignore":
            continue
        _, records = read_sheet_rows(file_path, sm.sheet_name, sm.header_row)

        if sm.role in ("crew", "crew_wide"):
            for rec in records:
                rnum = int(rec.get("__row_number__", 0))
                crew_id = _extract_field(rec, sm, "crew_id", issues, rnum, "")
                if not crew_id:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            sheet=sm.sheet_name,
                            row_number=rnum,
                            field="crew_id",
                            message="Missing required Crew ID",
                        )
                    )
                    continue
                if crew_id in seen_crew_ids:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            sheet=sm.sheet_name,
                            row_number=rnum,
                            crew_id=crew_id,
                            field="crew_id",
                            message=f"Duplicate Crew ID '{crew_id}'",
                        )
                    )
                seen_crew_ids.add(crew_id)

                surname = _extract_field(rec, sm, "surname", issues, rnum, crew_id)
                given_name = _extract_field(rec, sm, "given_name", issues, rnum, crew_id)
                if not surname:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            sheet=sm.sheet_name,
                            row_number=rnum,
                            crew_id=crew_id,
                            field="surname",
                            message="Missing required Surname",
                        )
                    )

                raw_rank = _extract_field(rec, sm, "rank", issues, rnum, crew_id)
                rank_code, rank_name = _resolve_master(
                    raw_rank, "ranks", vmap_ranks, valid_ranks, issues, sm.sheet_name, rnum, crew_id, required=True
                )

                raw_nat = _extract_field(rec, sm, "nationality", issues, rnum, crew_id)
                _, nat_name = _resolve_master(
                    raw_nat, "nationalities", vmap_nats, valid_nats, issues, sm.sheet_name, rnum, crew_id, required=False
                )

                dob = _extract_field(rec, sm, "dob", issues, rnum, crew_id)
                passport = _extract_field(rec, sm, "passport_no", issues, rnum, crew_id)
                seaman_book = _extract_field(rec, sm, "seaman_book_no", issues, rnum, crew_id)

                raw_vessel = _extract_field(rec, sm, "vessel", issues, rnum, crew_id)
                vessel_code, vessel_name = _resolve_master(
                    raw_vessel, "vessels", vmap_vessels, valid_vessels, issues, sm.sheet_name, rnum, crew_id, required=False
                )

                sign_on = _extract_field(rec, sm, "sign_on_date", issues, rnum, crew_id)
                relief = _extract_field(rec, sm, "relief_date", issues, rnum, crew_id)

                raw_agent = _extract_field(rec, sm, "manning_agent", issues, rnum, crew_id)
                _, agent_name = _resolve_master(
                    raw_agent, "manning_agents", vmap_agents, valid_agents, issues, sm.sheet_name, rnum, crew_id, required=False
                )

                crew_rows.append([
                    crew_id,
                    surname,
                    given_name,
                    rank_code,
                    rank_name,
                    nat_name or raw_nat,
                    dob,
                    passport,
                    seaman_book,
                    vessel_code,
                    vessel_name,
                    sign_on,
                    relief,
                    agent_name or raw_agent,
                ])

                # Unpivot wide certificate/training columns if crew_wide
                if sm.role == "crew_wide":
                    for wc in sm.wide_columns:
                        raw_dt = clean_str(rec.get(wc.source_column))
                        if not raw_dt:
                            continue
                        formatted_dt, dt_err = parse_date_dd_mmm_yyyy(rec.get(wc.source_column))
                        if dt_err:
                            issues.append(
                                ValidationIssue(
                                    severity="error",
                                    sheet=sm.sheet_name,
                                    row_number=rnum,
                                    crew_id=crew_id,
                                    field=wc.source_column,
                                    message=dt_err,
                                )
                            )
                            continue
                        valid_map = valid_lics if wc.category == "licenses" else valid_trns
                        if not wc.sail_code or wc.sail_code not in valid_map:
                            issues.append(
                                ValidationIssue(
                                    severity="warning",
                                    sheet=sm.sheet_name,
                                    row_number=rnum,
                                    crew_id=crew_id,
                                    field=wc.source_column,
                                    message=f"Wide column '{wc.source_column}' is unmapped in client SAIL masters — skipped",
                                )
                            )
                            continue
                        if wc.category == "licenses":
                            license_rows.append([
                                crew_id,
                                wc.sail_code,
                                valid_map[wc.sail_code],
                                "",
                                "",
                                formatted_dt,
                                "",
                            ])
                        else:
                            training_rows.append([
                                crew_id,
                                wc.sail_code,
                                valid_map[wc.sail_code],
                                "",
                                "",
                                formatted_dt,
                                "",
                            ])

        elif sm.role == "licenses":
            for rec in records:
                rnum = int(rec.get("__row_number__", 0))
                crew_id = _extract_field(rec, sm, "crew_id", issues, rnum, "")
                raw_lic = _extract_field(rec, sm, "license_name", issues, rnum, crew_id)
                lic_no = _extract_field(rec, sm, "license_number", issues, rnum, crew_id)
                issue_dt = _extract_field(rec, sm, "issue_date", issues, rnum, crew_id)
                expiry_dt = _extract_field(rec, sm, "expiry_date", issues, rnum, crew_id)
                authority = _extract_field(rec, sm, "issuing_authority", issues, rnum, crew_id)

                hit = vmap_lics.get(raw_lic.strip().lower()) if raw_lic else None
                if hit and hit[2] == "trainings" and hit[0] and hit[0] in valid_trns:
                    # Smart cross-routing: client placed a Training inside their Licenses sheet
                    training_rows.append([crew_id, hit[0], valid_trns[hit[0]], lic_no, issue_dt, expiry_dt, authority])
                    rerouted_count += 1
                    continue

                lic_code, lic_name = _resolve_master(
                    raw_lic, "licenses", vmap_lics, valid_lics, issues, sm.sheet_name, rnum, crew_id, required=True
                )
                if not lic_code:
                    continue
                license_rows.append([crew_id, lic_code, lic_name, lic_no, issue_dt, expiry_dt, authority])

        elif sm.role == "trainings":
            for rec in records:
                rnum = int(rec.get("__row_number__", 0))
                crew_id = _extract_field(rec, sm, "crew_id", issues, rnum, "")
                raw_trn = _extract_field(rec, sm, "training_name", issues, rnum, crew_id)
                cert_no = _extract_field(rec, sm, "certificate_number", issues, rnum, crew_id)
                comp_dt = _extract_field(rec, sm, "completion_date", issues, rnum, crew_id)
                expiry_dt = _extract_field(rec, sm, "expiry_date", issues, rnum, crew_id)
                center = _extract_field(rec, sm, "training_center", issues, rnum, crew_id)

                hit = vmap_trns.get(raw_trn.strip().lower()) if raw_trn else None
                if hit and hit[2] == "licenses" and hit[0] and hit[0] in valid_lics:
                    # Smart cross-routing: client placed a License/DCE inside their Trainings sheet
                    license_rows.append([crew_id, hit[0], valid_lics[hit[0]], cert_no, comp_dt, expiry_dt, center])
                    rerouted_count += 1
                    continue

                trn_code, trn_name = _resolve_master(
                    raw_trn, "trainings", vmap_trns, valid_trns, issues, sm.sheet_name, rnum, crew_id, required=True
                )
                if not trn_code:
                    continue
                training_rows.append([crew_id, trn_code, trn_name, cert_no, comp_dt, expiry_dt, center])

    # Populate a clean copy of the client's official SAIL template (if uploaded) or fallback template
    job_id = f"job-{uuid.uuid4().hex[:10]}"
    sail_out = OUTPUT_DIR / f"{job_id}_SAIL_Upload_Ready.xlsx"
    report_out = OUTPUT_DIR / f"{job_id}_Exception_Report.xlsx"

    client_tpl = store.get_client_template(profile.client_id)
    tpl_path = Path(client_tpl[1]) if client_tpl and Path(client_tpl[1]).exists() else TEMPLATE_PATH

    wb = load_workbook(tpl_path)
    if "Crew Details" in wb.sheetnames:
        _write_real_sail_template(wb, crew_rows, license_rows, training_rows)
    else:
        ws_crew = wb["Crew"]
        for row in crew_rows:
            ws_crew.append(row)
        ws_lic = wb["Licenses"]
        for row in license_rows:
            ws_lic.append(row)
        ws_trn = wb["Trainings"]
        for row in training_rows:
            ws_trn.append(row)
    wb.save(sail_out)

    _write_exception_report(report_out, issues)

    err_count = sum(1 for i in issues if i.severity == "error")
    warn_count = sum(1 for i in issues if i.severity == "warning")
    result = ConversionResult(
        job_id=job_id,
        client_id=profile.client_id,
        source_filename=source_filename,
        total_crew=len(crew_rows),
        total_licenses=len(license_rows),
        total_trainings=len(training_rows),
        rerouted_count=rerouted_count,
        error_count=err_count,
        warning_count=warn_count,
        issues=issues,
        sail_download_url=f"/api/jobs/{job_id}/download/sail",
        report_download_url=f"/api/jobs/{job_id}/download/report",
        created_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    )
    store.save_conversion_job(result, str(sail_out), str(report_out))
    return result
