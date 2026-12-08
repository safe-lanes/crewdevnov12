from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple

from openpyxl import load_workbook
from pydantic import BaseModel, Field
from rapidfuzz import fuzz

from app.db import store
from app.models.schemas import ClientMasterPack, ConversionResult, MasterItem, ValidationIssue
from app.services.exporter import (
    OUTPUT_DIR,
    _clear_all_template_example_rows,
    _clear_example_row_2,
    _write_exception_report,
)
from app.services.imo_lookup import normalize_imo, resolve_many_imos, resolve_vessel_imo
from app.services.transforms import clean_str, parse_date_dd_mmm_yyyy

SailDestSheet = Literal[
    "Licenses & Certificates",
    "Training Courses",
    "Travel Documents",
    "Travel Visas",
    "Ignore",
]


class SuperEcoCertRule(BaseModel):
    source_category: str
    source_type: str
    occurrence_count: int = 1
    dest_sheet: SailDestSheet
    sail_code: Optional[str] = None
    sail_name: str
    issuing_authority_hint: Optional[str] = None
    confidence: Literal["high", "medium", "keep_original", "unmapped"] = "high"
    reason: str = ""


class VesselResolution(BaseModel):
    imo: str
    company_or_external: Literal["Company", "External"]
    vessel_name: str
    vessel_type: str
    source: str  # company_master | external_cache | live_web_lookup | fallback


class SuperEcoBatchAnalysis(BaseModel):
    batch_id: str
    client_id: str
    client_name: str
    filenames: List[str]
    crew_count: int
    crew_ids: List[str]
    total_certificates: int
    total_services: int
    total_training_events: int
    auto_mapped_high: int
    keep_original_count: int
    rules: List[SuperEcoCertRule] = Field(default_factory=list)
    vessel_resolutions: List[VesselResolution] = Field(default_factory=list)
    unknown_imos: List[str] = Field(default_factory=list)


# SuperEco fleet IMO -> (Company/External, Vessel Name, Vessel Type)
SUPERECO_IMO_FLEET: Dict[str, Tuple[str, str, str]] = {
    "9240706": ("Company", "Nicos Tomasos", "Oil Products Tanker"),
    "9240718": ("External", "Rosa Tomasos", "Chemical/Oil Products Tanker"),
    "9240720": ("External", "Emmanuel Tomasos", "Chemical/Oil Products Tanker"),
    "9538165": ("Company", "Superba", "Chemical Tanker"),
    "9538177": ("Company", "Atlas", "Chemical Tanker"),
    "9723007": ("Company", "Aldebaran", "Chemical Tanker"),
    "9723019": ("Company", "Antares", "Chemical Tanker"),
    "9797266": ("Company", "Atlantic Pride", "Chemical Tanker"),
    "9808314": ("Company", "Gemma", "Chemical Tanker"),
    "9808326": ("Company", "Diadema", "Chemical Tanker"),
    "9935557": ("Company", "Theanoula", "Chemical Tanker"),
}

NATIONALITY_TO_COUNTRY: Dict[str, str] = {
    "polish": "Poland",
    "greek": "Greece",
    "cypriot": "Cyprus",
    "filipino": "Philippines",
    "indian": "India",
    "ukrainian": "Ukraine",
    "russian": "Russia",
    "romanian": "Romania",
    "bulgarian": "Bulgaria",
    "croatian": "Croatia",
    "maltese": "Malta",
    "bahamian": "Bahamas",
    "luxembourg": "Luxembourg",
    "panamanian": "Panama",
    "liberian": "Liberia",
    "marshall islands": "Marshall Islands",
    "british": "United Kingdom",
    "italian": "Italy",
    "spanish": "Spain",
    "georgian": "Georgia",
    "turkish": "Turkey",
    "indonesian": "Indonesia",
    "myanmar": "Myanmar",
    "chinese": "China",
}

FLAG_PREFIXES = [
    ("BAHAMAS", "Bahamas"),
    ("LUXEMBOURG", "Luxembourg"),
    ("MALTA", "Malta"),
    ("PANAMA", "Panama"),
    ("LIBERIA", "Liberia"),
    ("MARSHALL ISLANDS", "Marshall Islands"),
    ("CYPRUS", "Cyprus"),
    ("GREECE", "Greece"),
    ("POLAND", "Poland"),
    ("SINGAPORE", "Singapore"),
    ("UNITED KINGDOM", "United Kingdom"),
    ("USA", "United States"),
    ("US ", "United States"),
]

# Curated SuperEco Certificate Type -> (dest_sheet, sail_code_or_None, fallback_name, reason)
# Handles typos, STCW references, and SuperEco-specific abbreviations cleanly.
SUPERECO_CURATED_RULES: List[Tuple[str, SailDestSheet, Optional[str], str, str]] = [
    # Licenses / Diplomas / Flag Endorsements
    (r"^master$|stcw\s*a?-?ii/2", "Licenses & Certificates", "LIC007", "COC Master", "Master Diploma / STCW II/2 -> COC Master (LIC007)"),
    (r"chief\s*(mate|officer)", "Licenses & Certificates", "LIC008", "COC Chief Mate", "Chief Mate COC -> LIC008"),
    (r"2nd\s*(mate|officer)|second\s*(mate|officer)|oow\s*deck|stcw\s*a?-?ii/1", "Licenses & Certificates", "LIC009", "COC 2nd Mate / OOW", "Deck OOW / STCW II/1 -> LIC009"),
    (r"chief\s*engineer|stcw\s*a?-?iii/2", "Licenses & Certificates", "LIC010", "COC Chief Engineer", "Chief Engineer COC / STCW III/2 -> LIC010"),
    (r"2nd\s*engineer|second\s*engineer", "Licenses & Certificates", "LIC011", "COC 2nd Engineer", "2nd Engineer COC -> LIC011"),
    (r"3rd\s*engineer|4th\s*engineer|oow\s*engine|stcw\s*a?-?iii/1", "Licenses & Certificates", "LIC012", "COC 3rd/4th Engineer", "Engine OOW / STCW III/1 -> LIC012"),
    (r"electro[-\s]*technical\s*officer|\beto\b.*coc|stcw\s*a?-?iii/6", "Licenses & Certificates", "LIC013", "COC ETO", "ETO COC / STCW III/6 -> LIC013"),
    (r"\bgmdss\b|\bgoc\b|\broc\b|a-?iv/2", "Licenses & Certificates", "LIC021", "GMDSS", "GMDSS / GOC / STCW A-IV/2 -> LIC021"),
    (r"\batct\b|dce.*chem.*manag", "Licenses & Certificates", "LIC004", "DCE_Chem_Management", "Advanced Chemical Tanker Endorsement (ATCT) -> LIC004"),
    (r"\bbtct\b|dce.*chem.*oper", "Licenses & Certificates", "LIC003", "DCE_Chem_Operation", "Basic Chemical Tanker Endorsement (BTCT) -> LIC003"),
    (r"\batot\b|dce.*oil.*manag", "Licenses & Certificates", "LIC002", "DCE_Oil_Management", "Advanced Oil Tanker Endorsement (ATOT) -> LIC002"),
    (r"\bbtot\b|dce.*oil.*oper", "Licenses & Certificates", "LIC001", "DCE_Oil_Operation", "Basic Oil Tanker Endorsement (BTOT) -> LIC001"),
    (r"\bcoc\b|certificate\s*of\s*competenc|certificate\s*of\s*endorsement|\bcoe\b|flag\s*endorsement", "Licenses & Certificates", "LIC007", "COC Master", "Flag COC/COE Endorsement -> Licenses & Certificates"),

    # STCW & Mandatory Training Courses (handles SuperEco typos like FIGHITNG, RESQUE, ACOUNTABILITY, ANALISYS)
    (r"advanced\s*fire\s*figh|a-?vi/3", "Training Courses", "SA006", "Advanced Fire Fighting (AFF)", "STCW A-VI/3 / AFF -> SA006"),
    (r"basic\s*safety\s*training|a-?vi/1-1\s*to\s*1-4", "Training Courses", "SA005", "Basic Safety Training", "STCW A-VI/1-1 to 1-4 -> SA005"),
    (r"personal\s*survival\s*tech|a-?vi/1-1\b", "Training Courses", "SA001", "Personal Survival Techniques (PST)", "STCW A-VI/1-1 -> SA001"),
    (r"fire\s*prevention|basic\s*fire\s*figh|a-?vi/1-2", "Training Courses", "SA002", "Fire Prevention and Fire Fighting (FPFF)", "STCW A-VI/1-2 -> SA002"),
    (r"elementary\s*first\s*aid|a-?vi/1-3", "Training Courses", "SA003", "Elementary First Aid (EFA)", "STCW A-VI/1-3 -> SA003"),
    (r"social\s*responsibilities|personal\s*safety.*social|a-?vi/1-4", "Training Courses", "SA004", "Personal Safety and Social Responsibilities (PSSR)", "STCW A-VI/1-4 -> SA004"),
    (r"survival\s*craft.*res[cq]ue|a-?vi/2-1", "Training Courses", "SA007", "Proficiency in Survival Craft & Rescue Boats (PSCRB)", "STCW A-VI/2-1 -> SA007"),
    (r"fast\s*res[cq]ue\s*boat|a-?vi/2-2", "Training Courses", "SA008", "Proficiency in Fast Rescue Boats (PFRB)", "STCW A-VI/2-2 -> SA008"),
    (r"medical\s*first\s*aid|a-?vi/4-1", "Training Courses", "SA009", "Medical First Aid", "STCW A-VI/4-1 -> SA009"),
    (r"medical\s*care|a-?vi/4-2", "Training Courses", "SA010", "Medical Care", "STCW A-VI/4-2 -> SA010"),
    (r"security\s*awareness|a-?vi/6-1", "Training Courses", "SB001", "Security Awareness Training", "STCW A-VI/6-1 -> SB001"),
    (r"designated\s*security\s*duties|a-?vi/6-2", "Training Courses", "SB002", "Security Training for Seafarers with Designated Security Duties (STSDSD)", "STCW A-VI/6-2 -> SB002"),
    (r"ship'?s?\s*security\s*officer|a-?vi/5", "Training Courses", "SB003", "Ship Security Officer (SSO)", "STCW A-VI/5 -> SB003"),
    (r"advanced\s*training\s*oil\s*tanker|a-?v/1-1-2", "Training Courses", "SC003", "Advanced Training for Oil Tanker Cargo Operations", "STCW A-V/1-1-2 -> SC003"),
    (r"advanced\s*training\s*chemical\s*tanker|a-?v/1-1-3", "Training Courses", "SC004", "Advanced Training for Chemical Tanker Cargo Operations", "STCW A-V/1-1-3 -> SC004"),
    (r"ecdis\s*generic|imo\s*course\s*1\.27", "Training Courses", "SD001", "Electronic Chart Display & Information System (ECDIS) – Generic", "IMO 1.27 ECDIS Generic -> SD001"),
    (r"ecdis\s*jrc\s*901", "Training Courses", "SD005", "ECDIS Type Specific - JRC 901B", "ECDIS JRC 901B -> SD005"),
    (r"ecdis\s*jrc\s*9201|ecdis\s*type", "Training Courses", "SD007", "ECDIS Type specific - Others", "ECDIS Type Specific -> SD007"),
    (r"bridge\s*resource\s*management|\bbrm\b", "Training Courses", "ND001", "Bridge Resource Management (BRM)", "BRM -> ND001"),
    (r"bridge\s*team\s*management|\bbtm\b", "Training Courses", "ND002", "Bridge Team Management (BTM)", "BTM -> ND002"),
    (r"ship\s*simulator.*bridge\s*teamwork", "Training Courses", "SD003", "Ship Simulator and Bridge Teamwork", "Ship Simulator & Bridge Teamwork -> SD003"),
    (r"bridge\s*man[oe]+v.*simulator|ship'?s?\s*handling", "Training Courses", "ND003", "Ship Handling and Manoeuvring", "Ship Handling / IMO 1.22 -> ND003"),
    (r"cargo\s*handling\s*simulator|cargo\s*handling", "Training Courses", "NC001", "Oil Tanker Cargo & Ballast Handling Simulator", "Cargo Handling Simulator (IMO 2.06) -> NC001"),
    (r"ship\s*to\s*ship|\bsts\b", "Training Courses", "NC010", "Ship-to-Ship (STS) Transfer Operations", "STS Transfer -> NC010"),
    (r"ship'?s?\s*safety\s*officer", "Training Courses", "NA001", "Safety Officer Training", "Ship's Safety Officer -> NA001"),
    (r"incident\s*investigation|ro[ou]te?\s*cause", "Training Courses", "NA002", "Incident Investigation & Root Cause Analysis", "Incident Investigation & RCA -> NA002"),
    (r"risk\s*assessment", "Training Courses", "NA003", "Risk Assessment and Management", "Risk Assessment -> NA003"),
    (r"cyber\s*security", "Training Courses", "NB001", "Cyber Security Awareness", "Cyber Security Awareness -> NB001"),
    (r"^marpol$", "Training Courses", "NF003", "Environment Compliance / MARPOL Course", "MARPOL -> NF003"),
    (r"media\s*training", "Training Courses", "NG004", "Media Response & Crisis Communications", "Media Training -> NG004"),
    (r"management\s*leadership|leadership.*a[c]+ountability", "Training Courses", "NG002", "Leadership & Managerial Skills (Management Level)", "Leadership & Accountability -> NG002"),
    (r"train\s*the\s*trainer", "Training Courses", "NG005", "Train-the-Trainer (Instructor Training)", "Train the Trainer -> NG005"),

    # Travel Visas & Travel / Identity / Health Documents (detected even if misfiled in Certificates!)
    (r"\bvisa\b|\bc1\s*/?\s*d\b|\bb1\s*/?\s*b2\b|\bschengen\b|maritime\s*crew\s*visa|\bmcv\b|entry\s*permit|shore\s*pass", "Travel Visas", None, "", "Visa / Entry Permit detected semantically -> Travel Visas"),
    (r"\bpassport\b|seaman'?s?\s*book|\bcdc\b|\bsirb\b|\bsid\b|seafarer\s*identity", "Travel Documents", None, "", "Passport / Seaman Book / Identity Doc -> Travel Documents"),
    (r"criminal\s*record|police\s*clearance|good\s*conduct|authenticity", "Travel Documents", None, "", "Administrative/identity document -> Travel Documents"),
    (r"yellow\s*fever\s*vaccin", "Travel Documents", None, "Yellow Fever Vaccination", "Health/Vaccination -> Travel Documents (typo fixed)"),
    (r"vaccin|covid|cholera|polio|hepatitis|tetanus|medical\s*fitness|\beng\s*1\b|ilo\s*medical|mlc\s*medical|drug\s*(&|and)\s*alcohol", "Travel Documents", None, "", "Medical / Vaccination / Fitness document -> Travel Documents"),
]


def _clean_null(val: Any) -> str:
    s = clean_str(val)
    if s.lower() in ("null", "none", "n/a", "nan"):
        return ""
    # Strip trailing ".0" from Excel float IDs/phones
    if re.fullmatch(r"\d+\.0", s):
        return s[:-2]
    return s


def _normalize(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _find_sheet(wb, candidates: List[str]) -> Optional[str]:
    by_norm = {re.sub(r"[^a-z0-9]+", "", s.lower()): s for s in wb.sheetnames}
    for cand in candidates:
        nc = re.sub(r"[^a-z0-9]+", "", cand.lower())
        if nc in by_norm:
            return by_norm[nc]
    return None


def is_supereco_workbook(file_path: Path) -> bool:
    if file_path.suffix.lower() != ".xlsx":
        return False
    wb = load_workbook(file_path, data_only=True, read_only=True)
    try:
        crew_sh = _find_sheet(wb, ["Crew"])
        cert_sh = _find_sheet(wb, ["Certificates"])
        if not crew_sh or not cert_sh:
            return False
        ws = wb[crew_sh]
        hdr = [clean_str(c).lower() for c in next(ws.iter_rows(min_row=1, max_row=1, values_only=True), ())]
        return "unique sf id" in hdr
    finally:
        wb.close()


def _read_table(wb, sheet_name: Optional[str]) -> List[Dict[str, Any]]:
    if not sheet_name or sheet_name not in wb.sheetnames:
        return []
    ws = wb[sheet_name]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return []
    headers = [clean_str(c) for c in rows[0]]
    out: List[Dict[str, Any]] = []
    for idx, r in enumerate(rows[1:], start=2):
        if not r or not any(v is not None and _clean_null(v) != "" for v in r):
            continue
        rec = {"__row_number__": idx}
        for c_i, h in enumerate(headers):
            if h:
                rec[h] = r[c_i] if c_i < len(r) else None
        out.append(rec)
    return out


def _extract_flag_prefix(cert_type: str) -> Optional[str]:
    up = cert_type.strip().upper()
    for prefix, country in FLAG_PREFIXES:
        if up.startswith(prefix):
            return country
    return None


def _match_rank(raw_rank: str, masters: ClientMasterPack) -> str:
    if not raw_rank:
        return ""
    nr = _normalize(raw_rank)
    for m in masters.ranks:
        if _normalize(m.name) == nr or _normalize(m.code) == nr or any(_normalize(a) == nr for a in m.aliases):
            return m.name
    best_name, best_score = raw_rank.title(), 0.0
    for m in masters.ranks:
        score = fuzz.token_sort_ratio(nr, _normalize(m.name))
        if score > best_score:
            best_score = score
            best_name = m.name
    return best_name if best_score >= 82 else raw_rank.title()


def _match_nationality(raw_nat: str, masters: ClientMasterPack) -> str:
    if not raw_nat:
        return ""
    nn = _normalize(raw_nat)
    for m in masters.nationalities:
        if _normalize(m.name) == nn or _normalize(m.code) == nn:
            return m.name
    return raw_nat.title()


def _match_manning_agent(raw_agent: str, masters: ClientMasterPack) -> str:
    if not raw_agent or raw_agent.upper() == "OFFICE":
        return ""
    na = _normalize(raw_agent)
    best_name, best_score = "", 0.0
    for m in masters.manning_agents:
        score = max(fuzz.token_sort_ratio(na, _normalize(m.name)), fuzz.partial_ratio(na, _normalize(m.name)))
        if score > best_score:
            best_score = score
            best_name = m.name
    return best_name if best_score >= 78 else raw_agent


def _classify_certificate(
    src_cat: str,
    src_type: str,
    masters: ClientMasterPack,
    value_memory: Dict[str, Dict[str, Tuple[str, str, Optional[str]]]],
) -> SuperEcoCertRule:
    cat_l = src_cat.strip().lower()
    ctype = src_type.strip()
    ctype_l = ctype.lower()

    lic_by_code = {m.code: m.name for m in masters.licenses}
    trn_by_code = {m.code: m.name for m in masters.trainings}

    # 1. Category-driven deterministic destinations
    if cat_l == "seaman books":
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Travel Documents",
            sail_code=None,
            sail_name=f"Seaman Book - {ctype}",
            confidence="high",
            reason="Seaman Books category -> Travel Documents",
        )

    if cat_l == "visa":
        country = _extract_flag_prefix(ctype) or re.sub(r"\bvisa\b", "", ctype, flags=re.I).strip().title()
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Travel Visas",
            sail_code=None,
            sail_name=country or ctype,
            issuing_authority_hint=country,
            confidence="high",
            reason="Visa category -> Travel Visas",
        )

    if cat_l == "health certificates":
        clean_name = "Yellow Fever Vaccination" if "yellow fever" in ctype_l else ctype
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Travel Documents",
            sail_code=None,
            sail_name=clean_name,
            confidence="high",
            reason="Health Certificates -> Travel Documents",
        )

    # 2. Check saved per-client value memory first (reviewer overrides persist!)
    mem_key = f"{cat_l}::{ctype_l}"
    for mem_cat in ("licenses", "trainings"):
        hit = value_memory.get(mem_cat, {}).get(mem_key)
        if hit:
            code, name, tgt = hit
            dest: SailDestSheet = "Training Courses" if tgt == "trainings" else "Licenses & Certificates"
            return SuperEcoCertRule(
                source_category=src_cat,
                source_type=ctype,
                dest_sheet=dest,
                sail_code=code,
                sail_name=name,
                issuing_authority_hint=_extract_flag_prefix(ctype),
                confidence="high",
                reason="Reused from saved SuperEco reviewer memory",
            )

    # 3. Curated maritime & STCW rules (fixes SuperEco typos, STCW codes, and misfiled docs across all 4 sheets)
    flag_hint = _extract_flag_prefix(ctype)
    for pattern, dest_sheet, code, fallback_name, reason in SUPERECO_CURATED_RULES:
        if re.search(pattern, ctype_l):
            if dest_sheet == "Travel Visas":
                country = flag_hint or re.sub(r"\b(visa|c1\s*/?\s*d|b1\s*/?\s*b2|mcv|entry\s*permit|shore\s*pass)\b", "", ctype, flags=re.I).strip().title()
                return SuperEcoCertRule(
                    source_category=src_cat,
                    source_type=ctype,
                    dest_sheet="Travel Visas",
                    sail_code=None,
                    sail_name=country or ctype,
                    issuing_authority_hint=country or flag_hint,
                    confidence="high",
                    reason=reason,
                )
            if dest_sheet == "Licenses & Certificates" and code and code in lic_by_code:
                sail_name = lic_by_code[code]
                return SuperEcoCertRule(
                    source_category=src_cat,
                    source_type=ctype,
                    dest_sheet=dest_sheet,
                    sail_code=code,
                    sail_name=sail_name,
                    issuing_authority_hint=flag_hint,
                    confidence="high",
                    reason=reason,
                )
            if dest_sheet == "Training Courses" and code and code in trn_by_code:
                return SuperEcoCertRule(
                    source_category=src_cat,
                    source_type=ctype,
                    dest_sheet=dest_sheet,
                    sail_code=code,
                    sail_name=trn_by_code[code],
                    issuing_authority_hint=flag_hint,
                    confidence="high",
                    reason=reason,
                )
            return SuperEcoCertRule(
                source_category=src_cat,
                source_type=ctype,
                dest_sheet=dest_sheet,
                sail_code=code,
                sail_name=fallback_name or ctype,
                issuing_authority_hint=flag_hint,
                confidence="high",
                reason=reason,
            )

    # 4. Endorsement / Diploma fallback -> Licenses & Certificates
    if cat_l in ("diplomas", "endorsement", "endorsements"):
        # If it's a bare flag name like "MALTA" under Endorsement, it's a Flag COC Endorsement
        if flag_hint and _normalize(ctype) == _normalize(flag_hint) and "LIC007" in lic_by_code:
            return SuperEcoCertRule(
                source_category=src_cat,
                source_type=ctype,
                dest_sheet="Licenses & Certificates",
                sail_code="LIC007",
                sail_name=lic_by_code["LIC007"],
                issuing_authority_hint=flag_hint,
                confidence="high",
                reason=f"{flag_hint} Flag Endorsement -> COC Master (LIC007)",
            )
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Licenses & Certificates",
            sail_code=None,
            sail_name=ctype,
            issuing_authority_hint=flag_hint,
            confidence="keep_original",
            reason=f"{src_cat} kept in Licenses & Certificates",
        )

    # 5. High-confidence fuzzy match against Trainings (97) and Licenses (24)
    norm_val = _normalize(ctype)
    best_trn: Tuple[Optional[MasterItem], float] = (None, 0.0)
    for m in masters.trainings:
        for cand in [m.code, m.name, *m.aliases]:
            sc = max(fuzz.token_sort_ratio(norm_val, _normalize(cand)), fuzz.ratio(norm_val, _normalize(cand)))
            if sc > best_trn[1]:
                best_trn = (m, sc)

    best_lic: Tuple[Optional[MasterItem], float] = (None, 0.0)
    for m in masters.licenses:
        for cand in [m.code, m.name, *m.aliases]:
            sc = max(fuzz.token_sort_ratio(norm_val, _normalize(cand)), fuzz.ratio(norm_val, _normalize(cand)))
            if sc > best_lic[1]:
                best_lic = (m, sc)

    if best_lic[0] and best_lic[1] >= 85 and best_lic[1] >= best_trn[1]:
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Licenses & Certificates",
            sail_code=best_lic[0].code,
            sail_name=best_lic[0].name,
            issuing_authority_hint=flag_hint,
            confidence="high",
            reason=f"Matched SAIL License master ({int(best_lic[1])}%)",
        )
    if best_trn[0] and best_trn[1] >= 85:
        return SuperEcoCertRule(
            source_category=src_cat,
            source_type=ctype,
            dest_sheet="Training Courses",
            sail_code=best_trn[0].code,
            sail_name=best_trn[0].name,
            confidence="high",
            reason=f"Matched SAIL Training master ({int(best_trn[1])}%)",
        )

    # 6. Client-specific course not in SuperEco 97 trainings -> keep original name in Training Courses
    return SuperEcoCertRule(
        source_category=src_cat,
        source_type=ctype,
        dest_sheet="Training Courses",
        sail_code=None,
        sail_name=ctype,
        confidence="keep_original",
        reason="Client-specific course not in SAIL 97-training master — kept as-is in Training Courses (remap optional)",
    )


def analyze_supereco_batch(
    batch_id: str,
    client_id: str,
    client_name: str,
    file_entries: List[Tuple[str, Path]],
    masters: ClientMasterPack,
    allow_live_web: bool = True,
) -> SuperEcoBatchAnalysis:
    value_memory = store.get_value_memory(client_id)
    company_imos = store.get_client_vessel_imos(client_id)
    crew_ids: List[str] = []
    total_certs = 0
    total_services = 0
    total_trn_events = 0
    seen_raw_imos: set[str] = set()
    unknown_imos_set: set[str] = set()
    cert_counts: Dict[Tuple[str, str], int] = {}

    for _fname, fpath in file_entries:
        wb = load_workbook(fpath, data_only=True, read_only=True)
        try:
            crew_rows = _read_table(wb, _find_sheet(wb, ["Crew"]))
            for r in crew_rows:
                cid = _clean_null(r.get("Unique sf ID"))
                if cid and cid not in crew_ids:
                    crew_ids.append(cid)

            cert_rows = _read_table(wb, _find_sheet(wb, ["Certificates"]))
            total_certs += len(cert_rows)
            for r in cert_rows:
                cat = _clean_null(r.get("Certificates Category")) or "Certificates"
                ctype = _clean_null(r.get("Certificate Type"))
                if ctype:
                    key = (cat, ctype)
                    cert_counts[key] = cert_counts.get(key, 0) + 1

            svc_rows = _read_table(wb, _find_sheet(wb, ["Services (Contracts)", "Services(Contracts)", "Services"]))
            total_services += len(svc_rows)
            for r in svc_rows:
                imo = normalize_imo(_clean_null(r.get("Vessel IMO")))
                if imo:
                    seen_raw_imos.add(imo)

            trn_rows = _read_table(wb, _find_sheet(wb, ["Training", "Trainings"]))
            total_trn_events += len(trn_rows)
            for r in trn_rows:
                ev = _clean_null(r.get("SQEVENT_DESCR"))
                if ev:
                    key = ("Training Sheet", ev)
                    cert_counts[key] = cert_counts.get(key, 0) + 1
        finally:
            wb.close()

    # Resolve all unique IMOs in parallel (Company master -> SQLite cache -> parallel live lookup)
    imo_resolved_map = resolve_many_imos(
        client_id, seen_raw_imos, company_imos=company_imos, allow_live_web=allow_live_web
    )
    seen_imos: Dict[str, VesselResolution] = {}
    for imo, (comp_ext, v_name, v_type, src) in imo_resolved_map.items():
        seen_imos[imo] = VesselResolution(
            imo=imo,
            company_or_external="Company" if comp_ext == "Company" else "External",
            vessel_name=v_name,
            vessel_type=v_type,
            source=src,
        )
        if src == "fallback":
            unknown_imos_set.add(imo)

    rules: List[SuperEcoCertRule] = []
    for (cat, ctype), count in cert_counts.items():
        rule = _classify_certificate(cat, ctype, masters, value_memory)
        rule.occurrence_count = count
        rules.append(rule)

    # Sort: keep_original / unmapped first so reviewer only glances at the few non-master items
    order = {"unmapped": 0, "keep_original": 1, "medium": 2, "high": 3}
    rules.sort(key=lambda r: (order.get(r.confidence, 4), r.dest_sheet, r.source_type.lower()))

    vessel_resolutions = sorted(
        seen_imos.values(),
        key=lambda v: (0 if v.company_or_external == "Company" else 1, v.vessel_name.lower()),
    )

    return SuperEcoBatchAnalysis(
        batch_id=batch_id,
        client_id=client_id,
        client_name=client_name,
        filenames=[fn for fn, _ in file_entries],
        crew_count=len(crew_ids),
        crew_ids=crew_ids,
        total_certificates=total_certs,
        total_services=total_services,
        total_training_events=total_trn_events,
        auto_mapped_high=sum(1 for r in rules if r.confidence == "high"),
        keep_original_count=sum(1 for r in rules if r.confidence == "keep_original"),
        rules=rules,
        vessel_resolutions=vessel_resolutions,
        unknown_imos=sorted(unknown_imos_set),
    )


def _detect_visa_type_and_number(raw_doc_no: str) -> Tuple[str, str]:
    s = raw_doc_no.strip()
    if not s:
        return "", ""
    up = s.upper()
    if re.fullmatch(r"C1\s*/\s*D|B1\s*/\s*B2|C1|D|SCHENGEN|TRANSIT", up):
        return up.replace(" ", ""), ""
    return "", s


def _extract_training_crew_id(trec: Dict[str, Any], default_emp_id: str) -> str:
    for col in ("Unique sf ID", "SEAFARER_ID", "SF_ID", "CREW_ID", "EMP_ID", "Employee ID", "CODE"):
        val = _clean_null(trec.get(col))
        if val:
            return val
    return default_emp_id


def convert_supereco_batch(
    client_id: str,
    file_entries: List[Tuple[str, Path]],
    rules: List[SuperEcoCertRule],
    masters: ClientMasterPack,
    allow_live_web: bool = True,
) -> ConversionResult:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    company_imos = store.get_client_vessel_imos(client_id)

    # Build lookup by (cat_lower, type_lower)
    rule_map: Dict[Tuple[str, str], SuperEcoCertRule] = {
        (r.source_category.strip().lower(), r.source_type.strip().lower()): r for r in rules
    }

    # Pass 1: Read all uploaded files & collect all IMOs + per-seafarer service/agent metadata
    # Grouping strictly by Unique sf ID ensures 100 separate files AND 1 combined 100-crew file behave identically!
    parsed_files: List[Tuple[str, List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], str]] = []
    all_raw_imos: set[str] = set()

    for fname, fpath in file_entries:
        wb = load_workbook(fpath, data_only=True, read_only=True)
        try:
            crew_tbl = _read_table(wb, _find_sheet(wb, ["Crew"]))
            cert_tbl = _read_table(wb, _find_sheet(wb, ["Certificates"]))
            svc_tbl = _read_table(wb, _find_sheet(wb, ["Services (Contracts)", "Services(Contracts)", "Services"]))
            trn_tbl = _read_table(wb, _find_sheet(wb, ["Training", "Trainings"]))
        finally:
            wb.close()

        # Single-crew fallback ID (only applies when a file contains 1 seafarer and child sheet omits Unique sf ID)
        file_crew_ids = [_clean_null(c.get("Unique sf ID")) for c in crew_tbl if _clean_null(c.get("Unique sf ID"))]
        default_emp_id = file_crew_ids[0] if len(file_crew_ids) == 1 else ""
        for srec in svc_tbl:
            imo = normalize_imo(_clean_null(srec.get("Vessel IMO")))
            if imo:
                all_raw_imos.add(imo)
        parsed_files.append((fname, crew_tbl, cert_tbl, svc_tbl, trn_tbl, default_emp_id))

    # Parallel IMO resolution across the entire batch (Company master -> SQLite cache -> 6-worker live lookup)
    imo_resolved_map = resolve_many_imos(
        client_id, all_raw_imos, company_imos=company_imos, allow_live_web=allow_live_web
    )

    # Rule 2: Compute earliest Sign on Date on COMPANY vessels ONLY, grouped per Unique sf ID
    earliest_company_dt_by_cid: Dict[str, datetime] = {}
    inferred_agent_by_cid: Dict[str, str] = {}

    for _fname, _crew_tbl, _cert_tbl, svc_tbl, trn_tbl, default_emp_id in parsed_files:
        for srec in svc_tbl:
            cid = _clean_null(srec.get("Unique sf ID")) or default_emp_id
            if not cid:
                continue
            imo = normalize_imo(_clean_null(srec.get("Vessel IMO")))
            comp_ext = imo_resolved_map.get(imo, ("External", "", "", "empty"))[0] if imo else "External"
            if comp_ext == "Company":
                for col in ("Sign on Date", "Start Date"):
                    raw_d = _clean_null(srec.get(col))
                    if raw_d:
                        fmt, err = parse_date_dd_mmm_yyyy(raw_d)
                        if not err and fmt:
                            dt = datetime.strptime(fmt, "%d-%b-%Y")
                            prev = earliest_company_dt_by_cid.get(cid)
                            if prev is None or dt < prev:
                                earliest_company_dt_by_cid[cid] = dt
                            break

        for trec in trn_tbl:
            cid = _extract_training_crew_id(trec, default_emp_id)
            if not cid or cid in inferred_agent_by_cid:
                continue
            ag = _clean_null(trec.get("AGENT"))
            if ag and ag.upper() != "OFFICE":
                inferred_agent_by_cid[cid] = _match_manning_agent(ag, masters)

    # Pass 2: Build all 6 SAIL sheet datasets
    crew_records: List[Dict[str, str]] = []
    travel_docs: List[List[str]] = []
    travel_visas: List[List[str]] = []
    license_rows: List[List[str]] = []
    sea_service_rows: List[List[str]] = []
    training_rows: List[List[str]] = []
    issues: List[ValidationIssue] = []
    rerouted_count = 0
    service_seq_by_cid: Dict[str, int] = {}
    train_seq_by_cid: Dict[str, int] = {}

    for fname, crew_tbl, cert_tbl, svc_tbl, trn_tbl, default_emp_id in parsed_files:
        for crec in crew_tbl:
            emp_id = _clean_null(crec.get("Unique sf ID"))
            dob_str, dob_err = parse_date_dd_mmm_yyyy(crec.get("DoB")) if _clean_null(crec.get("DoB")) else ("", None)
            if dob_err:
                issues.append(ValidationIssue(severity="error", sheet=fname, row_number=int(crec["__row_number__"]), crew_id=emp_id, field="DoB", message=dob_err))
            pool_status = _clean_null(crec.get("Pool status")).upper()
            status_val = "Active" if pool_status in ("ON BOARD", "AVAILABLE", "IN USE") else ""
            rec_dt = earliest_company_dt_by_cid[emp_id].strftime("%d-%b-%Y") if emp_id in earliest_company_dt_by_cid else ""

            crew_records.append(
                {
                    "Employee ID": emp_id,
                    "First Name": _clean_null(crec.get("Firstname")),
                    "Middle Name": _clean_null(crec.get("Middle name")),
                    "Last Name / Family Name": _clean_null(crec.get("Lastname")),
                    "Gender": _clean_null(crec.get("Gender")),
                    "Date of Birth": dob_str,
                    "Nationality": _match_nationality(_clean_null(crec.get("Nationality")), masters),
                    "Present Rank / Designation": _match_rank(_clean_null(crec.get("Rank")), masters),
                    "Current Status": status_val,
                    "Email Address": _clean_null(crec.get("Email")),
                    "Mobile Number": _clean_null(crec.get("Phone")),
                    "Phone / Landline": _clean_null(crec.get("Secondary phone")),
                    "Place of Birth (City)": _clean_null(crec.get("Place of birth")),
                    "Height (cm)": _clean_null(crec.get("Height")),
                    "Weight (kg)": _clean_null(crec.get("Weight")),
                    "Manning Agent": inferred_agent_by_cid.get(emp_id, ""),
                    "Date of Recruitment": rec_dt,
                    "Father's Name": _clean_null(crec.get("Father name")),
                    "Mother's Name": _clean_null(crec.get("Mother name")),
                }
            )

        # Process Certificates -> 4 SAIL sheets
        for r in cert_tbl:
            cid = _clean_null(r.get("Unique sf ID")) or default_emp_id
            src_cat = _clean_null(r.get("Certificates Category")) or "Certificates"
            src_type = _clean_null(r.get("Certificate Type"))
            if not src_type:
                continue
            rule = rule_map.get((src_cat.lower(), src_type.lower()))
            if not rule or rule.dest_sheet == "Ignore":
                continue

            doc_no = _clean_null(r.get("Document ID #"))
            issue_dt, _ = parse_date_dd_mmm_yyyy(r.get("Issue Date")) if _clean_null(r.get("Issue Date")) else ("", None)
            expiry_dt, _ = parse_date_dd_mmm_yyyy(r.get("Expiry Date")) if _clean_null(r.get("Expiry Date")) else ("", None)
            raw_country = _clean_null(r.get("Issuing Country"))
            authority = NATIONALITY_TO_COUNTRY.get(raw_country.lower(), raw_country.title()) if raw_country else (rule.issuing_authority_hint or "")
            cert_id = _clean_null(r.get("Certificate ID"))
            att_ref = f"{cid}-CERT-{cert_id}" if cert_id else f"{cid}-CERT"

            # Count cross-routed items
            if (src_cat.lower() == "certificates" and rule.dest_sheet != "Training Courses") or (
                src_cat.lower() == "other certificates" and rule.dest_sheet == "Training Courses"
            ):
                rerouted_count += 1

            if rule.dest_sheet == "Travel Documents":
                travel_docs.append([cid, rule.sail_name, doc_no, issue_dt, expiry_dt, authority, att_ref])
            elif rule.dest_sheet == "Travel Visas":
                v_type, v_num = _detect_visa_type_and_number(doc_no)
                travel_visas.append([cid, rule.sail_name, v_type, v_num, issue_dt, expiry_dt, att_ref])
            elif rule.dest_sheet == "Licenses & Certificates":
                license_rows.append([cid, rule.sail_name, doc_no, authority, issue_dt, expiry_dt, att_ref])
            elif rule.dest_sheet == "Training Courses":
                training_rows.append([cid, rule.sail_name, doc_no, authority, issue_dt, expiry_dt, att_ref])

        # Process Training / Trainings sheet events -> Training Courses (per Unique sf ID)
        for trec in trn_tbl:
            ev = _clean_null(trec.get("SQEVENT_DESCR"))
            if not ev:
                continue
            cid = _extract_training_crew_id(trec, default_emp_id)
            rule = rule_map.get(("training sheet", ev.lower()))
            if rule and rule.dest_sheet == "Ignore":
                continue
            course_name = rule.sail_name if rule else ev
            closed_dt, _ = parse_date_dd_mmm_yyyy(trec.get("closed_date")) if _clean_null(trec.get("closed_date")) else ("", None)
            due_dt, _ = parse_date_dd_mmm_yyyy(trec.get("DUE_DATE")) if _clean_null(trec.get("DUE_DATE")) else ("", None)
            t_idx = train_seq_by_cid.get(cid, 0) + 1
            train_seq_by_cid[cid] = t_idx
            att_ref = f"{cid}-TRAIN-{t_idx}"
            training_rows.append([cid, course_name, "", "", closed_dt, due_dt, att_ref])

        # Process Services (Contracts) -> Sea Service History (per Unique sf ID)
        for srec in svc_tbl:
            cid = _clean_null(srec.get("Unique sf ID")) or default_emp_id
            imo = normalize_imo(_clean_null(srec.get("Vessel IMO")))
            if imo:
                comp_ext, v_name, v_type, src = imo_resolved_map.get(imo, ("External", f"IMO {imo}", "Tanker", "fallback"))
            else:
                comp_ext, v_name, v_type, src = ("External", "", "", "empty")
            if src == "fallback" and imo:
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        sheet=fname,
                        row_number=int(srec["__row_number__"]),
                        crew_id=cid,
                        field="Vessel IMO",
                        message=f"Could not find external vessel details for IMO '{imo}' — defaulted to External",
                    )
                )

            rank_served = _match_rank(_clean_null(srec.get("Rank")), masters)
            raw_on = _clean_null(srec.get("Sign on Date")) or _clean_null(srec.get("Start Date"))
            raw_off = _clean_null(srec.get("Sign off Date")) or _clean_null(srec.get("End Date"))
            sign_on, _ = parse_date_dd_mmm_yyyy(raw_on) if raw_on else ("", None)
            sign_off, _ = parse_date_dd_mmm_yyyy(raw_off) if raw_off else ("", None)
            s_idx = service_seq_by_cid.get(cid, 0) + 1
            service_seq_by_cid[cid] = s_idx
            att_ref = f"{cid}-SERVICE-{s_idx:02d}"
            sea_service_rows.append([cid, comp_ext, v_name, v_type, rank_served, sign_on, sign_off, "", "", "", att_ref])

    # Write directly into SuperEco's official 14-sheet SAIL Crew Import Template
    job_id = f"job-{uuid.uuid4().hex[:10]}"
    sail_out = OUTPUT_DIR / f"{job_id}_SAIL_SuperEco_Ready.xlsx"
    report_out = OUTPUT_DIR / f"{job_id}_Exception_Report.xlsx"

    client_tpl = store.get_client_template(client_id)
    tpl_path = Path(client_tpl[1]) if client_tpl and Path(client_tpl[1]).exists() else store.SUPERECO_LOCAL
    wb_out = load_workbook(tpl_path)

    # Remove dummy example row (Row 2) from EVERY data sheet in the 14-sheet SAIL template
    _clear_all_template_example_rows(wb_out)

    # 1. Crew Details
    ws_crew = wb_out["Crew Details"]
    crew_hdr_idx = {clean_str(ws_crew.cell(1, c).value): c for c in range(1, ws_crew.max_column + 1)}
    for r_idx, crec in enumerate(crew_records, start=2):
        for hdr, val in crec.items():
            c_idx = crew_hdr_idx.get(hdr)
            if c_idx and val:
                ws_crew.cell(row=r_idx, column=c_idx).value = val

    # 2. Travel Documents
    if "Travel Documents" in wb_out.sheetnames:
        ws = wb_out["Travel Documents"]
        _clear_example_row_2(ws)
        for r_idx, row in enumerate(travel_docs, start=2):
            for c_idx, val in enumerate(row, start=1):
                ws.cell(row=r_idx, column=c_idx).value = val or None

    # 3. Travel Visas
    if "Travel Visas" in wb_out.sheetnames:
        ws = wb_out["Travel Visas"]
        _clear_example_row_2(ws)
        for r_idx, row in enumerate(travel_visas, start=2):
            for c_idx, val in enumerate(row, start=1):
                ws.cell(row=r_idx, column=c_idx).value = val or None

    # 4. Licenses & Certificates
    if "Licenses & Certificates" in wb_out.sheetnames:
        ws = wb_out["Licenses & Certificates"]
        _clear_example_row_2(ws)
        for r_idx, row in enumerate(license_rows, start=2):
            for c_idx, val in enumerate(row, start=1):
                ws.cell(row=r_idx, column=c_idx).value = val or None

    # 5. Sea Service History
    if "Sea Service History" in wb_out.sheetnames:
        ws = wb_out["Sea Service History"]
        _clear_example_row_2(ws)
        for r_idx, row in enumerate(sea_service_rows, start=2):
            for c_idx, val in enumerate(row, start=1):
                ws.cell(row=r_idx, column=c_idx).value = val or None

    # 6. Training Courses
    if "Training Courses" in wb_out.sheetnames:
        ws = wb_out["Training Courses"]
        _clear_example_row_2(ws)
        for r_idx, row in enumerate(training_rows, start=2):
            for c_idx, val in enumerate(row, start=1):
                ws.cell(row=r_idx, column=c_idx).value = val or None

    wb_out.save(sail_out)
    _write_exception_report(report_out, issues)

    err_count = sum(1 for i in issues if i.severity == "error")
    warn_count = sum(1 for i in issues if i.severity == "warning")
    result = ConversionResult(
        job_id=job_id,
        client_id=client_id,
        source_filename=", ".join(fn for fn, _ in file_entries),
        total_crew=len(crew_records),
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
