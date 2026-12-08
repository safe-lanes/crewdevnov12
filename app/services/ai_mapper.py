from __future__ import annotations

import json
import os
import re
from typing import Dict, List, Optional, Tuple
from pydantic import BaseModel
from rapidfuzz import fuzz

from app.db import store
from app.models.schemas import (
    ClientMappingProfile,
    ClientMasterPack,
    ColumnMapping,
    ConfidenceLevel,
    FileInspection,
    MasterItem,
    SheetInspection,
    SheetMapping,
    SheetRole,
    ValueMappingEntry,
    WideColumnMapping,
)

DEFAULT_AI_MODEL = os.getenv("SAIL_AI_MODEL", "gpt-6.1-sol")

# Target SAIL fields per sheet role
TARGET_FIELDS: Dict[str, List[str]] = {
    "crew": [
        "crew_id",
        "surname",
        "given_name",
        "rank",
        "nationality",
        "dob",
        "passport_no",
        "seaman_book_no",
        "vessel",
        "sign_on_date",
        "relief_date",
        "manning_agent",
    ],
    "licenses": [
        "crew_id",
        "license_name",
        "license_number",
        "issue_date",
        "expiry_date",
        "issuing_authority",
    ],
    "trainings": [
        "crew_id",
        "training_name",
        "certificate_number",
        "completion_date",
        "expiry_date",
        "training_center",
    ],
}

HEADER_SYNONYMS: Dict[str, List[str]] = {
    "crew_id": ["crew id", "emp code", "crew no", "seafarer id", "employee id", "staff id", "id"],
    "surname": ["surname", "last name", "family name"],
    "given_name": ["given name", "first name", "forename"],
    "full_name": ["full name", "crew name", "seafarer name", "name"],
    "rank": ["rank", "position", "designation", "role"],
    "nationality": ["nationality", "country", "nation", "citizenship"],
    "dob": ["dob", "date of birth", "birth date", "birthday"],
    "passport_no": ["passport", "passport no", "passport #", "passport number"],
    "seaman_book_no": ["seaman book", "seaman book no", "cdc", "cdc no", "sb no"],
    "vessel": ["vessel", "vessel name", "ship", "ship name"],
    "sign_on_date": ["sign on", "sign-on", "sign on date", "joined date", "joining date", "embarkation"],
    "relief_date": ["relief", "relief date", "contract end", "sign off", "due date"],
    "manning_agent": ["manning agent", "agent", "manning office", "agency", "crewing agent"],
    "license_name": ["license", "license type", "license name", "document", "document type", "certificate type"],
    "license_number": ["license number", "doc no", "document no", "number", "cert no"],
    "issue_date": ["issue", "issue date", "issued", "date issued"],
    "expiry_date": ["expiry", "expiry date", "valid until", "valid till", "expires", "expiration"],
    "issuing_authority": ["issuing authority", "authority", "flag / authority", "flag", "issuer"],
    "training_name": ["training", "training title", "training name", "course", "course name", "stcw course"],
    "certificate_number": ["certificate number", "certificate #", "cert no", "doc no"],
    "completion_date": ["completion date", "completed", "date done", "issue date", "training date"],
    "training_center": ["training center", "center", "institute", "academy", "school"],
}

DATE_FIELDS = {"dob", "sign_on_date", "relief_date", "issue_date", "expiry_date", "completion_date"}


class _LLMSheetResult(BaseModel):
    sheets: List[SheetMapping]


class _LLMValueResult(BaseModel):
    mappings: List[ValueMappingEntry]


def ai_is_configured() -> bool:
    return bool(os.getenv("OPENAI_API_KEY", "").strip())


def _normalize(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _best_master_match_with_score_local(raw_val: str, items: List[MasterItem]) -> Tuple[ValueMappingEntry, float]:
    norm_val = _normalize(raw_val)
    if not norm_val:
        return ValueMappingEntry(source_value=raw_val, confidence="unmapped", reason="Empty value"), 0.0

    # 1. Exact match on code, name, or alias
    for item in items:
        candidates = [item.code, item.name, *item.aliases]
        for cand in candidates:
            if _normalize(cand) == norm_val:
                return (
                    ValueMappingEntry(
                        source_value=raw_val,
                        sail_code=item.code,
                        sail_name=item.name,
                        confidence="high",
                        reason=f"Exact match on '{cand}'",
                    ),
                    100.0,
                )

    # 2. RapidFuzz similarity across code, name, and aliases
    best_item: Optional[MasterItem] = None
    best_score = 0.0
    best_cand = ""
    for item in items:
        for cand in [item.code, item.name, *item.aliases]:
            score = max(
                fuzz.token_sort_ratio(norm_val, _normalize(cand)),
                fuzz.ratio(norm_val, _normalize(cand)),
            )
            if score > best_score:
                best_score = score
                best_item = item
                best_cand = cand

    if best_item and best_score >= 85:
        return (
            ValueMappingEntry(
                source_value=raw_val,
                sail_code=best_item.code,
                sail_name=best_item.name,
                confidence="high",
                reason=f"Fuzzy match ({int(best_score)}%) with '{best_cand}'",
            ),
            best_score,
        )
    if best_item and best_score >= 68:
        return (
            ValueMappingEntry(
                source_value=raw_val,
                sail_code=best_item.code,
                sail_name=best_item.name,
                confidence="medium",
                reason=f"Partial fuzzy match ({int(best_score)}%) with '{best_cand}' — review recommended",
            ),
            best_score,
        )
    return (
        ValueMappingEntry(
            source_value=raw_val,
            sail_code=None,
            sail_name=None,
            confidence="unmapped",
            reason=f"No reliable match in client SAIL masters (best score {int(best_score)}%)",
        ),
        best_score,
    )


def _best_master_match_local(raw_val: str, items: List[MasterItem]) -> ValueMappingEntry:
    entry, _ = _best_master_match_with_score_local(raw_val, items)
    return entry


def _best_cross_category_match_local(
    raw_val: str,
    primary_cat: str,
    masters: ClientMasterPack,
) -> ValueMappingEntry:
    """
    For licenses and trainings, checks BOTH master lists so a training accidentally placed
    in a client's Licenses sheet (or a license placed in Trainings) is automatically
    recognized and routed to the right SAIL sheet.
    """
    if primary_cat not in ("licenses", "trainings"):
        return _best_master_match_local(raw_val, getattr(masters, primary_cat))

    other_cat = "trainings" if primary_cat == "licenses" else "licenses"
    primary_items = getattr(masters, primary_cat)
    other_items = getattr(masters, other_cat)

    primary_entry, primary_score = _best_master_match_with_score_local(raw_val, primary_items)
    primary_entry.target_category = primary_cat

    if not other_items:
        return primary_entry

    other_entry, other_score = _best_master_match_with_score_local(raw_val, other_items)

    # Only auto-route across categories on a HIGH-confidence match so weak partial
    # overlaps (e.g. "Medical Fitness" vs "Medical First Aid") stay unmapped for review.
    should_reroute = (
        other_entry.confidence == "high"
        and (
            primary_entry.confidence != "high"
            or (other_score >= primary_score + 10)
        )
    )
    if should_reroute:
        target_label = "Trainings" if other_cat == "trainings" else "Licenses"
        other_entry.target_category = other_cat
        other_entry.reason = f"Auto-routed to {target_label}: {other_entry.reason}"
        return other_entry

    return primary_entry


def _detect_wide_columns(headers: List[str], masters: ClientMasterPack) -> List[WideColumnMapping]:
    wide_cols: List[WideColumnMapping] = []
    for h in headers:
        hl = h.lower()
        if any(k in hl for k in ("expiry", "valid", "due")) and not any(
            k in hl for k in ("relief", "contract", "sign", "passport", "seaman", "cdc")
        ):
            # Strip date suffix to get certificate/course label
            base = re.sub(r"\b(expiry|valid until|valid till|due|date|expires)\b", "", h, flags=re.I).strip(" -_/")
            if not base:
                continue
            trn_match = _best_master_match_local(base, masters.trainings)
            lic_match = _best_master_match_local(base, masters.licenses)

            if lic_match.confidence == "high" and trn_match.confidence != "high":
                wide_cols.append(
                    WideColumnMapping(
                        source_column=h,
                        category="licenses",
                        sail_code=lic_match.sail_code,
                        sail_name=lic_match.sail_name,
                        date_field="expiry_date",
                        confidence=lic_match.confidence,
                        reason=f"Wide license column '{base}': {lic_match.reason}",
                    )
                )
            elif trn_match.confidence in ("high", "medium"):
                wide_cols.append(
                    WideColumnMapping(
                        source_column=h,
                        category="trainings",
                        sail_code=trn_match.sail_code,
                        sail_name=trn_match.sail_name,
                        date_field="expiry_date",
                        confidence=trn_match.confidence,
                        reason=f"Wide training column '{base}': {trn_match.reason}",
                    )
                )
            elif lic_match.confidence == "medium":
                wide_cols.append(
                    WideColumnMapping(
                        source_column=h,
                        category="licenses",
                        sail_code=lic_match.sail_code,
                        sail_name=lic_match.sail_name,
                        date_field="expiry_date",
                        confidence=lic_match.confidence,
                        reason=f"Wide license column '{base}': {lic_match.reason}",
                    )
                )
            else:
                wide_cols.append(
                    WideColumnMapping(
                        source_column=h,
                        category="trainings",
                        sail_code=None,
                        sail_name=None,
                        date_field="expiry_date",
                        confidence="unmapped",
                        reason=f"Wide column '{base}' not matched to client SAIL masters",
                    )
                )
    return wide_cols


def _infer_sheet_role_local(sheet: SheetInspection, masters: ClientMasterPack) -> Tuple[SheetRole, List[WideColumnMapping]]:
    name_l = sheet.sheet_name.lower()
    headers_l = " ".join(h.lower() for h in sheet.headers)

    wide_cols = _detect_wide_columns(sheet.headers, masters)
    if len(wide_cols) >= 2 and any(k in headers_l for k in ("rank", "surname", "name", "vessel")):
        return "crew_wide", wide_cols

    if any(k in name_l for k in ("train", "course", "stcw")):
        return "trainings", []
    if any(k in name_l for k in ("licen", "cert", "coc", "doc")):
        return "licenses", []
    if any(k in name_l for k in ("crew", "seafarer", "staff", "roster")):
        return "crew", []

    # Fall back to header clues
    if any(k in headers_l for k in ("course", "training", "institute")):
        return "trainings", []
    if any(k in headers_l for k in ("license", "authority", "flag")):
        return "licenses", []
    if any(k in headers_l for k in ("rank", "passport", "vessel", "surname", "full name")):
        return "crew", []
    return "ignore", []


def _match_header_local(target: str, headers: List[str]) -> Optional[Tuple[str, ConfidenceLevel, str]]:
    syns = HEADER_SYNONYMS.get(target, [target.replace("_", " ")])
    for h in headers:
        nh = _normalize(h)
        for s in syns:
            if nh == _normalize(s):
                return h, "high", f"Exact header match '{h}'"

    best_h = None
    best_score = 0.0
    for h in headers:
        nh = _normalize(h)
        for s in syns:
            score = fuzz.token_set_ratio(nh, _normalize(s))
            if score > best_score:
                best_score = score
                best_h = h
    if best_h and best_score >= 82:
        return best_h, "medium", f"Fuzzy header match '{best_h}' ({int(best_score)}%)"
    return None


def _build_sheet_mappings_local(inspection: FileInspection, masters: ClientMasterPack) -> List[SheetMapping]:
    results: List[SheetMapping] = []
    for sh in inspection.sheets:
        role, wide_cols = _infer_sheet_role_local(sh, masters)
        if role == "ignore":
            results.append(SheetMapping(sheet_name=sh.sheet_name, role="ignore", header_row=sh.detected_header_row))
            continue

        field_role = "crew" if role == "crew_wide" else role
        col_maps: List[ColumnMapping] = []
        full_name_match = _match_header_local("full_name", sh.headers) if field_role == "crew" else None

        for target in TARGET_FIELDS[field_role]:
            matched = _match_header_local(target, sh.headers)
            transform = "parse_date_dd_mmm_yyyy" if target in DATE_FIELDS else "direct_copy"

            if not matched and target == "surname" and full_name_match:
                col_maps.append(
                    ColumnMapping(
                        target_field="surname",
                        source_columns=[full_name_match[0]],
                        transform="split_surname",
                        confidence="high",
                        reason=f"Split surname from combined column '{full_name_match[0]}'",
                    )
                )
            elif not matched and target == "given_name" and full_name_match:
                col_maps.append(
                    ColumnMapping(
                        target_field="given_name",
                        source_columns=[full_name_match[0]],
                        transform="split_given_name",
                        confidence="high",
                        reason=f"Split given name from combined column '{full_name_match[0]}'",
                    )
                )
            elif matched:
                col_maps.append(
                    ColumnMapping(
                        target_field=target,
                        source_columns=[matched[0]],
                        transform=transform,
                        confidence=matched[1],
                        reason=matched[2],
                    )
                )
            else:
                col_maps.append(
                    ColumnMapping(
                        target_field=target,
                        source_columns=[],
                        transform=transform,
                        confidence="unmapped",
                        reason="Not found in sheet headers",
                    )
                )

        results.append(
            SheetMapping(
                sheet_name=sh.sheet_name,
                role=role,
                header_row=sh.detected_header_row,
                layout="wide" if role == "crew_wide" else "tall",
                column_mappings=col_maps,
                wide_columns=wide_cols,
            )
        )
    return results


def _build_sheet_mappings_openai(inspection: FileInspection, masters: ClientMasterPack) -> List[SheetMapping]:
    from openai import OpenAI

    client = OpenAI()
    compact_sheets = [
        {
            "sheet_name": s.sheet_name,
            "detected_header_row": s.detected_header_row,
            "headers": s.headers,
            "preview_rows": s.preview_rows[:8],
        }
        for s in inspection.sheets
    ]
    prompt = (
        "You are a maritime crewing data migration specialist converting client spreadsheets into SAIL Crewing format.\n"
        "Inspect the uploaded sheets and map each sheet to a role: crew, licenses, trainings, crew_wide (a single sheet containing both crew fields AND multiple certificate/training expiry columns), or ignore.\n"
        "For crew_wide sheets, set layout='wide' and list the certificate/training expiry columns in wide_columns using ONLY valid codes from the provided client SAIL masters.\n"
        "For combined full-name columns, map surname with transform='split_surname' and given_name with transform='split_given_name'.\n"
        "Use transform='parse_date_dd_mmm_yyyy' for all date fields.\n"
        f"Target fields per role: {json.dumps(TARGET_FIELDS)}\n"
        f"Client SAIL trainings: {json.dumps([t.model_dump() for t in masters.trainings])}\n"
        f"Client SAIL licenses: {json.dumps([l.model_dump() for l in masters.licenses])}\n"
        f"Uploaded sheets preview: {json.dumps(compact_sheets)}"
    )

    resp = client.beta.chat.completions.parse(
        model=DEFAULT_AI_MODEL,
        messages=[
            {"role": "system", "content": "Return a strict structured mapping profile. Never invent SAIL codes."},
            {"role": "user", "content": prompt},
        ],
        response_format=_LLMSheetResult,
    )
    parsed = resp.choices[0].message.parsed
    if not parsed:
        raise RuntimeError("OpenAI returned an empty sheet mapping response.")

    # Enforce master integrity on wide columns
    valid_trn = {t.code: t.name for t in masters.trainings}
    valid_lic = {l.code: l.name for l in masters.licenses}
    for sh in parsed.sheets:
        for wc in sh.wide_columns:
            valid_map = valid_lic if wc.category == "licenses" else valid_trn
            if wc.sail_code and wc.sail_code not in valid_map:
                wc.sail_code = None
                wc.sail_name = None
                wc.confidence = "unmapped"
                wc.reason = "AI suggested code not present in client SAIL masters"
            elif wc.sail_code:
                wc.sail_name = valid_map[wc.sail_code]
    return parsed.sheets


def _map_values_openai(
    category: str,
    unknown_values: List[str],
    masters: List[MasterItem],
    other_category: Optional[str] = None,
    other_masters: Optional[List[MasterItem]] = None,
) -> List[ValueMappingEntry]:
    from openai import OpenAI

    client = OpenAI()
    master_payload = [m.model_dump() for m in masters[:150]]
    cross_prompt = ""
    if other_category and other_masters:
        other_payload = [m.model_dump() for m in other_masters[:150]]
        cross_prompt = (
            f"\nIMPORTANT — Cross-category check: Clients frequently misfile trainings inside their Licenses sheet "
            f"or licenses inside their Trainings sheet.\n"
            f"- Set target_category='{category}' if the item belongs to {category}, OR set target_category='{other_category}' "
            f"if it actually belongs to the client's SAIL {other_category} master list.\n"
            f"- ONLY use a sail_code that appears verbatim in the master list for the chosen target_category.\n"
            f"Client SAIL {other_category} master list: {json.dumps(other_payload)}\n"
        )

    prompt = (
        f"Map each unique client value found in sheet category '{category}' to the closest item in this client's SAIL master list.\n"
        "Rules:\n"
        "- ONLY use sail_code values that appear verbatim in the provided SAIL master list.\n"
        "- If there is no true semantic match (e.g. an internal company course with no equivalent), set sail_code=null and confidence='unmapped'.\n"
        "- Never guess unrelated codes.\n"
        f"Client SAIL {category} master list: {json.dumps(master_payload)}\n"
        f"{cross_prompt}"
        f"Unique client values to map: {json.dumps(unknown_values)}"
    )
    resp = client.beta.chat.completions.parse(
        model=DEFAULT_AI_MODEL,
        messages=[
            {"role": "system", "content": "Return strict structured value mappings. Never hallucinate master codes."},
            {"role": "user", "content": prompt},
        ],
        response_format=_LLMValueResult,
    )
    parsed = resp.choices[0].message.parsed
    if not parsed:
        raise RuntimeError(f"OpenAI returned empty value mapping for {category}.")

    primary_lookup = {m.code: m.name for m in masters}
    other_lookup = {m.code: m.name for m in (other_masters or [])}
    sanitized: List[ValueMappingEntry] = []
    for entry in parsed.mappings:
        target_cat = entry.target_category or (category if category in ("licenses", "trainings") else None)
        if other_category and target_cat == other_category:
            lookup = other_lookup
        else:
            lookup = primary_lookup
            if category in ("licenses", "trainings"):
                target_cat = category
        entry.target_category = target_cat if category in ("licenses", "trainings") else None

        if entry.sail_code and entry.sail_code not in lookup:
            entry.sail_code = None
            entry.sail_name = None
            entry.confidence = "unmapped"
            entry.reason = "Rejected: code not in client SAIL masters"
        elif entry.sail_code:
            entry.sail_name = lookup[entry.sail_code]
            if other_category and target_cat == other_category and "routed" not in entry.reason.lower():
                target_label = "Trainings" if other_category == "trainings" else "Licenses"
                entry.reason = f"Auto-routed to {target_label}: {entry.reason}"
        sanitized.append(entry)
    return sanitized


def _collect_unique_values_for_categories(
    inspection: FileInspection,
    sheet_mappings: List[SheetMapping],
) -> Dict[str, List[str]]:
    category_field_map = {
        "vessels": ("crew", "vessel"),
        "ranks": ("crew", "rank"),
        "nationalities": ("crew", "nationality"),
        "manning_agents": ("crew", "manning_agent"),
        "licenses": ("licenses", "license_name"),
        "trainings": ("trainings", "training_name"),
    }
    sheet_lookup = {s.sheet_name: s for s in inspection.sheets}
    collected: Dict[str, List[str]] = {k: [] for k in category_field_map}

    for sm in sheet_mappings:
        insp = sheet_lookup.get(sm.sheet_name)
        if not insp or sm.role == "ignore":
            continue
        effective_role = "crew" if sm.role == "crew_wide" else sm.role
        for cat, (req_role, field_name) in category_field_map.items():
            if effective_role != req_role:
                continue
            cm = next((c for c in sm.column_mappings if c.target_field == field_name), None)
            if not cm or not cm.source_columns:
                continue
            src_col = cm.source_columns[0]
            for val in insp.unique_samples.get(src_col, []):
                if val not in collected[cat]:
                    collected[cat].append(val)
    return collected


def analyze_and_build_profile(
    client_id: str,
    client_name: str,
    inspection: FileInspection,
    masters: ClientMasterPack,
) -> ClientMappingProfile:
    # Check if we already have a saved profile for this exact client + header fingerprint
    saved_profile = store.get_saved_profile(client_id, inspection.header_fingerprint)
    value_memory = store.get_value_memory(client_id)

    use_ai = ai_is_configured()
    engine = "openai" if use_ai else "local_fuzzy"

    if saved_profile:
        sheet_mappings = saved_profile.sheets
        reused = True
    else:
        reused = False
        if use_ai:
            sheet_mappings = _build_sheet_mappings_openai(inspection, masters)
        else:
            sheet_mappings = _build_sheet_mappings_local(inspection, masters)

    # Collect unique values from the uploaded file and map against THIS client's SAIL masters
    unique_by_cat = _collect_unique_values_for_categories(inspection, sheet_mappings)
    master_lists: Dict[str, List[MasterItem]] = {
        "vessels": masters.vessels,
        "ranks": masters.ranks,
        "nationalities": masters.nationalities,
        "trainings": masters.trainings,
        "licenses": masters.licenses,
        "manning_agents": masters.manning_agents,
    }

    value_mappings: Dict[str, List[ValueMappingEntry]] = {}
    for cat, raw_values in unique_by_cat.items():
        if not raw_values:
            value_mappings[cat] = []
            continue

        cat_masters = master_lists[cat]
        valid_codes = {m.code: m.name for m in cat_masters}
        other_cat = "trainings" if cat == "licenses" else ("licenses" if cat == "trainings" else None)
        other_masters = master_lists[other_cat] if other_cat else []
        other_valid_codes = {m.code: m.name for m in other_masters}
        cat_mem = value_memory.get(cat, {})

        resolved: List[ValueMappingEntry] = []
        unknown: List[str] = []

        for val in raw_values:
            mem_hit = cat_mem.get(val.strip().lower())
            if mem_hit:
                mem_code, _mem_name, mem_target = mem_hit
                eff_target = mem_target or (cat if cat in ("licenses", "trainings") else None)
                target_lookup = other_valid_codes if (other_cat and eff_target == other_cat) else valid_codes
                if mem_code in target_lookup:
                    resolved.append(
                        ValueMappingEntry(
                            source_value=val,
                            sail_code=mem_code,
                            sail_name=target_lookup[mem_code],
                            target_category=eff_target if cat in ("licenses", "trainings") else None,
                            confidence="high",
                            reason=(
                                f"Reused from saved client memory (routed to {eff_target})"
                                if (other_cat and eff_target == other_cat)
                                else "Reused from saved client mapping memory"
                            ),
                        )
                    )
                    continue
            unknown.append(val)

        if unknown:
            if not cat_masters and not other_masters:
                # Client has not loaded a SAIL master list for this category yet (e.g. Trainings/Licenses pending)
                for val in unknown:
                    resolved.append(
                        ValueMappingEntry(
                            source_value=val,
                            sail_code=val,
                            sail_name=val,
                            target_category=cat if cat in ("licenses", "trainings") else None,
                            confidence="medium",
                            reason=f"No SAIL {cat} master list loaded yet — pass-through until masters are added",
                        )
                    )
            elif use_ai:
                ai_entries = _map_values_openai(cat, unknown, cat_masters, other_cat, other_masters)
                by_src = {e.source_value: e for e in ai_entries}
                for val in unknown:
                    resolved.append(by_src.get(val) or _best_cross_category_match_local(val, cat, masters))
            else:
                for val in unknown:
                    resolved.append(_best_cross_category_match_local(val, cat, masters))

        # Sort so unmapped / low / medium appear first for human review
        order = {"unmapped": 0, "low": 1, "medium": 2, "high": 3}
        resolved.sort(key=lambda e: (order.get(e.confidence, 4), e.source_value.lower()))
        value_mappings[cat] = resolved

    return ClientMappingProfile(
        client_id=client_id,
        client_name=client_name,
        header_fingerprint=inspection.header_fingerprint,
        source_filename=inspection.filename,
        mapper_engine=engine,
        ai_model=DEFAULT_AI_MODEL if use_ai else None,
        reused_saved_profile=reused,
        sheets=sheet_mappings,
        value_mappings=value_mappings,
    )
