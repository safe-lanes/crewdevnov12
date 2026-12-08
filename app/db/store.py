from __future__ import annotations

import json
import shutil
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from app.models.schemas import (
    ClientMappingProfile,
    ClientMasterPack,
    ClientRecord,
    ConversionResult,
    MasterItem,
)
from app.services.sail_template_parser import parse_sail_master_csv, parse_sail_template

DATA_DIR = Path("data")
DB_PATH = DATA_DIR / "converter.db"
TEMPLATES_DIR = Path("data/templates")
SUPERECO_ATTACHED = Path("attached_assets/SAIL_Crew_Import_Template_SuperEco_1796711365296.xlsx")
SUPERECO_LOCAL = Path("sample_data/SAIL_Crew_Import_Template_SuperEco.xlsx")
SUPERECO_LIC_ATTACHED = Path("attached_assets/master_licenses_dce_1796713360598.csv")
SUPERECO_LIC_LOCAL = Path("sample_data/supereco_licenses_master.csv")
SUPERECO_TRN_ATTACHED = Path("attached_assets/adm_training_master_v2_1796713360599.csv")
SUPERECO_TRN_LOCAL = Path("sample_data/supereco_training_master.csv")


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS clients (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS client_masters (
                client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
                masters_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS client_templates (
                client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS client_profiles (
                client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
                header_fingerprint TEXT NOT NULL,
                profile_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (client_id, header_fingerprint)
            );

            CREATE TABLE IF NOT EXISTS client_value_memory (
                client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
                category TEXT NOT NULL,
                source_value_norm TEXT NOT NULL,
                sail_code TEXT NOT NULL,
                sail_name TEXT NOT NULL,
                target_category TEXT,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (client_id, category, source_value_norm)
            );

            CREATE TABLE IF NOT EXISTS uploaded_files (
                file_id TEXT PRIMARY KEY,
                client_id TEXT NOT NULL,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                header_fingerprint TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS uploaded_batches (
                batch_id TEXT PRIMARY KEY,
                client_id TEXT NOT NULL,
                files_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS conversion_jobs (
                job_id TEXT PRIMARY KEY,
                client_id TEXT NOT NULL,
                result_json TEXT NOT NULL,
                sail_path TEXT NOT NULL,
                report_path TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS client_vessel_imos (
                client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
                imo TEXT NOT NULL,
                vessel_name TEXT NOT NULL,
                vessel_type TEXT NOT NULL DEFAULT 'Chemical Tanker',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (client_id, imo)
            );

            CREATE TABLE IF NOT EXISTS external_imo_cache (
                imo TEXT PRIMARY KEY,
                vessel_name TEXT NOT NULL,
                vessel_type TEXT NOT NULL DEFAULT 'Vessel',
                source TEXT NOT NULL DEFAULT 'vesselfinder',
                updated_at TEXT NOT NULL
            );
            """
        )
        # Safe migration for existing DBs missing target_category column
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(client_value_memory)").fetchall()}
        if "target_category" not in cols:
            conn.execute("ALTER TABLE client_value_memory ADD COLUMN target_category TEXT")
    seed_default_clients()
    seed_supereco_vessel_imos()


def _oceanic_masters() -> ClientMasterPack:
    return ClientMasterPack(
        vessels=[
            MasterItem(code="VSL-OCN-01", name="MV Oceanic Pioneer", aliases=["Oceanic Pioneer", "OCN Pioneer"]),
            MasterItem(code="VSL-OCN-02", name="MT Oceanic Horizon", aliases=["Oceanic Horizon", "OCN Horizon"]),
            MasterItem(code="VSL-OCN-03", name="MV Oceanic Crest", aliases=["Oceanic Crest"]),
        ],
        ranks=[
            MasterItem(code="MST", name="Master", aliases=["Captain", "Capt", "CAPT"]),
            MasterItem(code="CO", name="Chief Officer", aliases=["C/O", "Ch Off", "Chief Mate"]),
            MasterItem(code="2O", name="2nd Officer", aliases=["2/O", "Second Officer", "2nd Mate"]),
            MasterItem(code="CE", name="Chief Engineer", aliases=["C/E", "Ch Eng"]),
            MasterItem(code="ETO", name="Electrical Officer", aliases=["Electro Technical Officer", "E/O"]),
            MasterItem(code="BSN", name="Bosun", aliases=["Boatswain"]),
            MasterItem(code="AB", name="Able Seaman", aliases=["AB (P)", "AB (S)", "A.B."]),
        ],
        nationalities=[
            MasterItem(code="PHL", name="Filipino", aliases=["Philippines", "PH"]),
            MasterItem(code="IND", name="Indian", aliases=["India", "IN"]),
            MasterItem(code="MMR", name="Myanmar", aliases=["Burmese", "MM"]),
            MasterItem(code="CHN", name="Chinese", aliases=["China", "CN"]),
            MasterItem(code="LKA", name="Sri Lankan", aliases=["Sri Lanka", "LK"]),
        ],
        trainings=[
            MasterItem(code="OCN-BST", name="Basic Safety Training (STCW)", aliases=["BST", "Basic Safety", "STCW Basic Safety"]),
            MasterItem(code="OCN-AFF", name="Advanced Fire Fighting", aliases=["AFF", "Adv Fire Fighting", "Adv Fire"]),
            MasterItem(code="OCN-PSCRB", name="Proficiency in Survival Craft", aliases=["PSCRB", "Survival Craft"]),
            MasterItem(code="OCN-SSO", name="Ship Security Officer", aliases=["SSO", "Ship Security"]),
            MasterItem(code="OCN-ECDIS", name="ECDIS Generic & Type Specific", aliases=["ECDIS"]),
            MasterItem(code="OCN-BRM", name="Bridge Resource Management", aliases=["BRM"]),
        ],
        licenses=[
            MasterItem(code="LIC-COC-DECK", name="Certificate of Competency (Deck)", aliases=["COC", "COC Deck", "COC Master", "Master Unlimited"]),
            MasterItem(code="LIC-COC-ENG", name="Certificate of Competency (Engine)", aliases=["COC Engine", "COC Chief Eng"]),
            MasterItem(code="LIC-GMDSS", name="GMDSS General Operator Certificate", aliases=["GMDSS", "GMDSS GOC", "GOC"]),
            MasterItem(code="LIC-MED", name="Seafarer Medical Fitness Certificate", aliases=["Medical", "Medical Fitness", "PEME"]),
            MasterItem(code="LIC-FLAG-PA", name="Panama Flag Endorsement", aliases=["Panama Endorsement", "Flag Endorsement"]),
        ],
        manning_agents=[
            MasterItem(code="MA-MANILA-01", name="Manila Crew Solutions", aliases=["Manila Crew", "MCS"]),
            MasterItem(code="MA-MUMBAI-01", name="Mumbai Maritime Agency", aliases=["Mumbai Maritime", "MMA"]),
            MasterItem(code="MA-YANGON-01", name="Yangon Seafarers Services", aliases=["Yangon Seafarers"]),
        ],
    )


def _pacific_masters() -> ClientMasterPack:
    return ClientMasterPack(
        vessels=[
            MasterItem(code="PAC-101", name="MV Pacific Star", aliases=["Pacific Star", "Pac Star"]),
            MasterItem(code="PAC-102", name="MV Pacific Voyager", aliases=["Pacific Voyager"]),
        ],
        ranks=[
            MasterItem(code="CAPT", name="Master", aliases=["Captain", "Capt", "MST"]),
            MasterItem(code="CHOFF", name="Chief Officer", aliases=["C/O", "Ch Off"]),
            MasterItem(code="2OFF", name="2nd Officer", aliases=["2/O", "Second Officer"]),
            MasterItem(code="CHENG", name="Chief Engineer", aliases=["C/E", "Ch Eng"]),
            MasterItem(code="AB", name="Able Seaman", aliases=["A.B."]),
        ],
        nationalities=[
            MasterItem(code="PH", name="Filipino", aliases=["Philippines"]),
            MasterItem(code="IN", name="Indian", aliases=["India"]),
            MasterItem(code="MM", name="Myanmar", aliases=["Burmese"]),
            MasterItem(code="ID", name="Indonesian", aliases=["Indonesia"]),
        ],
        trainings=[
            MasterItem(code="TR-01", name="STCW Basic Safety Training", aliases=["BST", "Basic Safety"]),
            MasterItem(code="TR-02", name="Advanced Fire Fighting", aliases=["AFF", "Adv Fire"]),
            MasterItem(code="TR-03", name="Medical First Aid", aliases=["MFA"]),
            MasterItem(code="TR-04", name="Security Awareness (PSA)", aliases=["PSA", "Ship Security"]),
        ],
        licenses=[
            MasterItem(code="LC-COC", name="STCW Certificate of Competency", aliases=["COC", "COC Deck", "COC Engine"]),
            MasterItem(code="LC-GMDSS", name="GMDSS Radio Operator", aliases=["GMDSS", "GOC"]),
            MasterItem(code="LC-MEDICAL", name="ILO/MLC Medical Certificate", aliases=["Medical", "Medical Fitness"]),
            MasterItem(code="LC-MARSHALL", name="Marshall Islands Endorsement", aliases=["MI Endorsement"]),
        ],
        manning_agents=[
            MasterItem(code="AG-SG-01", name="Singapore Crew Hub", aliases=["SG Crew Hub"]),
            MasterItem(code="AG-PH-02", name="Pacific Manila Crewing", aliases=["Pacific Manila"]),
        ],
    )


def seed_default_clients() -> None:
    with _connect() as conn:
        now = _utc_now()

        # Always ensure SuperEco real SAIL template client exists if template file is present
        supereco_exists = conn.execute("SELECT 1 FROM clients WHERE id = 'client-supereco'").fetchone()
        if SUPERECO_LIC_ATTACHED.exists() and not SUPERECO_LIC_LOCAL.exists():
            SUPERECO_LIC_LOCAL.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(SUPERECO_LIC_ATTACHED, SUPERECO_LIC_LOCAL)
        if SUPERECO_TRN_ATTACHED.exists() and not SUPERECO_TRN_LOCAL.exists():
            SUPERECO_TRN_LOCAL.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(SUPERECO_TRN_ATTACHED, SUPERECO_TRN_LOCAL)

        if not supereco_exists:
            if SUPERECO_ATTACHED.exists() and not SUPERECO_LOCAL.exists():
                SUPERECO_LOCAL.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(SUPERECO_ATTACHED, SUPERECO_LOCAL)
            if SUPERECO_LOCAL.exists():
                parsed_masters, _ = parse_sail_template(SUPERECO_LOCAL)
                if SUPERECO_LIC_LOCAL.exists():
                    parsed_masters.licenses = parse_sail_master_csv(SUPERECO_LIC_LOCAL, "licenses")
                if SUPERECO_TRN_LOCAL.exists():
                    parsed_masters.trainings = parse_sail_master_csv(SUPERECO_TRN_LOCAL, "trainings")
                conn.execute(
                    "INSERT INTO clients (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                    (
                        "client-supereco",
                        "SuperEco (Real SAIL Template)",
                        "Loaded from SAIL_Crew_Import_Template_SuperEco.xlsx + real License/DCE & Training master CSVs",
                        now,
                        now,
                    ),
                )
                conn.execute(
                    "INSERT INTO client_masters (client_id, masters_json, updated_at) VALUES (?, ?, ?)",
                    ("client-supereco", parsed_masters.model_dump_json(), now),
                )
                conn.execute(
                    "INSERT INTO client_templates (client_id, filename, file_path, updated_at) VALUES (?, ?, ?, ?)",
                    ("client-supereco", SUPERECO_LOCAL.name, str(SUPERECO_LOCAL), now),
                )
        else:
            # If SuperEco already existed with 0 trainings/licenses, auto-populate from CSVs
            row = conn.execute(
                "SELECT masters_json FROM client_masters WHERE client_id = 'client-supereco'"
            ).fetchone()
            if row:
                cur = ClientMasterPack.model_validate_json(row["masters_json"])
                changed = False
                if not cur.licenses and SUPERECO_LIC_LOCAL.exists():
                    cur.licenses = parse_sail_master_csv(SUPERECO_LIC_LOCAL, "licenses")
                    changed = True
                if not cur.trainings and SUPERECO_TRN_LOCAL.exists():
                    cur.trainings = parse_sail_master_csv(SUPERECO_TRN_LOCAL, "trainings")
                    changed = True
                if changed:
                    conn.execute(
                        "UPDATE client_masters SET masters_json = ?, updated_at = ? WHERE client_id = 'client-supereco'",
                        (cur.model_dump_json(), now),
                    )

        existing_dummy = conn.execute("SELECT 1 FROM clients WHERE id = 'client-oceanic'").fetchone()
        if existing_dummy:
            return
        seeds = [
            (
                "client-oceanic",
                "Oceanic Maritime Corp",
                "Sample tenant 1 — custom OCN-* training codes and Oceanic fleet vessels",
                _oceanic_masters(),
            ),
            (
                "client-pacific",
                "Pacific Star Shipping",
                "Sample tenant 2 — different TR-* / LC-* codes and Pacific fleet vessels",
                _pacific_masters(),
            ),
        ]
        for cid, name, desc, masters in seeds:
            conn.execute(
                "INSERT INTO clients (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (cid, name, desc, now, now),
            )
            conn.execute(
                "INSERT INTO client_masters (client_id, masters_json, updated_at) VALUES (?, ?, ?)",
                (cid, masters.model_dump_json(), now),
            )


def list_clients() -> List[ClientRecord]:
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT c.*, t.filename AS sail_template_filename
            FROM clients c
            LEFT JOIN client_templates t ON t.client_id = c.id
            ORDER BY CASE WHEN c.id = 'client-supereco' THEN 0 ELSE 1 END, c.created_at ASC
            """
        ).fetchall()
    return [ClientRecord(**dict(r)) for r in rows]


def get_client(client_id: str) -> Optional[ClientRecord]:
    with _connect() as conn:
        row = conn.execute(
            """
            SELECT c.*, t.filename AS sail_template_filename
            FROM clients c
            LEFT JOIN client_templates t ON t.client_id = c.id
            WHERE c.id = ?
            """,
            (client_id,),
        ).fetchone()
    return ClientRecord(**dict(row)) if row else None


def save_client_template(client_id: str, filename: str, file_path: str) -> None:
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO client_templates (client_id, filename, file_path, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(client_id) DO UPDATE SET
                filename = excluded.filename,
                file_path = excluded.file_path,
                updated_at = excluded.updated_at
            """,
            (client_id, filename, file_path, now),
        )
        conn.execute("UPDATE clients SET updated_at = ? WHERE id = ?", (now, client_id))


def get_client_template(client_id: str) -> Optional[Tuple[str, str]]:
    with _connect() as conn:
        row = conn.execute(
            "SELECT filename, file_path FROM client_templates WHERE client_id = ?",
            (client_id,),
        ).fetchone()
    if not row:
        return None
    return (row["filename"], row["file_path"])


def create_client(name: str, description: str = "") -> ClientRecord:
    cid = f"client-{uuid.uuid4().hex[:8]}"
    now = _utc_now()
    empty_masters = ClientMasterPack()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO clients (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (cid, name.strip(), description.strip(), now, now),
        )
        conn.execute(
            "INSERT INTO client_masters (client_id, masters_json, updated_at) VALUES (?, ?, ?)",
            (cid, empty_masters.model_dump_json(), now),
        )
    return ClientRecord(id=cid, name=name.strip(), description=description.strip(), created_at=now, updated_at=now)


def get_client_masters(client_id: str) -> Optional[ClientMasterPack]:
    with _connect() as conn:
        row = conn.execute(
            "SELECT masters_json FROM client_masters WHERE client_id = ?",
            (client_id,),
        ).fetchone()
    if not row:
        return None
    return ClientMasterPack.model_validate_json(row["masters_json"])


def save_client_masters(client_id: str, masters: ClientMasterPack) -> ClientMasterPack:
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO client_masters (client_id, masters_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(client_id) DO UPDATE SET masters_json = excluded.masters_json, updated_at = excluded.updated_at
            """,
            (client_id, masters.model_dump_json(), now),
        )
        conn.execute("UPDATE clients SET updated_at = ? WHERE id = ?", (now, client_id))
    return masters


def get_saved_profile(client_id: str, header_fingerprint: str) -> Optional[ClientMappingProfile]:
    with _connect() as conn:
        row = conn.execute(
            "SELECT profile_json FROM client_profiles WHERE client_id = ? AND header_fingerprint = ?",
            (client_id, header_fingerprint),
        ).fetchone()
    if not row:
        return None
    return ClientMappingProfile.model_validate_json(row["profile_json"])


def save_profile(profile: ClientMappingProfile) -> ClientMappingProfile:
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO client_profiles (client_id, header_fingerprint, profile_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(client_id, header_fingerprint)
            DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at
            """,
            (profile.client_id, profile.header_fingerprint, profile.model_dump_json(), now),
        )
        for category, entries in profile.value_mappings.items():
            for entry in entries:
                if entry.sail_code and entry.confidence != "unmapped":
                    norm = entry.source_value.strip().lower()
                    conn.execute(
                        """
                        INSERT INTO client_value_memory
                            (client_id, category, source_value_norm, sail_code, sail_name, target_category, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(client_id, category, source_value_norm)
                        DO UPDATE SET sail_code = excluded.sail_code,
                                      sail_name = excluded.sail_name,
                                      target_category = excluded.target_category,
                                      updated_at = excluded.updated_at
                        """,
                        (
                            profile.client_id,
                            category,
                            norm,
                            entry.sail_code,
                            entry.sail_name or entry.sail_code,
                            entry.target_category,
                            now,
                        ),
                    )
    return profile


def get_value_memory(client_id: str) -> Dict[str, Dict[str, Tuple[str, str, Optional[str]]]]:
    result: Dict[str, Dict[str, Tuple[str, str, Optional[str]]]] = {}
    with _connect() as conn:
        rows = conn.execute(
            "SELECT category, source_value_norm, sail_code, sail_name, target_category FROM client_value_memory WHERE client_id = ?",
            (client_id,),
        ).fetchall()
    for r in rows:
        result.setdefault(r["category"], {})[r["source_value_norm"]] = (
            r["sail_code"],
            r["sail_name"],
            r["target_category"],
        )
    return result


def register_uploaded_file(client_id: str, filename: str, file_path: str, header_fingerprint: str) -> str:
    file_id = f"file-{uuid.uuid4().hex[:10]}"
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO uploaded_files (file_id, client_id, filename, file_path, header_fingerprint, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (file_id, client_id, filename, file_path, header_fingerprint, now),
        )
    return file_id


def get_uploaded_file(file_id: str) -> Optional[Dict[str, str]]:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM uploaded_files WHERE file_id = ?", (file_id,)).fetchone()
    return dict(row) if row else None


def register_uploaded_batch(client_id: str, files: List[Tuple[str, str]]) -> str:
    batch_id = f"batch-{uuid.uuid4().hex[:10]}"
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO uploaded_batches (batch_id, client_id, files_json, created_at) VALUES (?, ?, ?, ?)",
            (batch_id, client_id, json.dumps(files), now),
        )
    return batch_id


def get_uploaded_batch(batch_id: str) -> Optional[List[Tuple[str, str]]]:
    with _connect() as conn:
        row = conn.execute("SELECT files_json FROM uploaded_batches WHERE batch_id = ?", (batch_id,)).fetchone()
    if not row:
        return None
    return [(item[0], item[1]) for item in json.loads(row["files_json"])]


def save_conversion_job(result: ConversionResult, sail_path: str, report_path: str) -> None:
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO conversion_jobs (job_id, client_id, result_json, sail_path, report_path, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (result.job_id, result.client_id, result.model_dump_json(), sail_path, report_path, result.created_at),
        )


def get_conversion_job(job_id: str) -> Optional[Tuple[ConversionResult, str, str]]:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM conversion_jobs WHERE job_id = ?", (job_id,)).fetchone()
    if not row:
        return None
    return (
        ConversionResult.model_validate_json(row["result_json"]),
        row["sail_path"],
        row["report_path"],
    )


def seed_supereco_vessel_imos() -> None:
    """Seeds SuperEco's known Company Vessel IMOs and baseline external cache if empty."""
    now = _utc_now()
    company_seed = [
        ("9240706", "Nicos Tomasos", "Oil Products Tanker"),
        ("9538165", "Superba", "Chemical Tanker"),
        ("9538177", "Atlas", "Chemical Tanker"),
        ("9723007", "Aldebaran", "Chemical Tanker"),
        ("9723019", "Antares", "Chemical Tanker"),
        ("9797266", "Atlantic Pride", "Chemical Tanker"),
        ("9808314", "Gemma", "Chemical Tanker"),
        ("9808326", "Diadema", "Chemical Tanker"),
        ("9935557", "Theanoula", "Chemical Tanker"),
    ]
    external_seed = [
        ("9240718", "Rosa Tomasos", "Chemical/Oil Products Tanker", "supereco_seed"),
        ("9240720", "Emmanuel Tomasos", "Chemical/Oil Products Tanker", "supereco_seed"),
    ]
    with _connect() as conn:
        has_client = conn.execute("SELECT 1 FROM clients WHERE id = 'client-supereco'").fetchone()
        if has_client:
            existing = conn.execute(
                "SELECT COUNT(*) AS c FROM client_vessel_imos WHERE client_id = 'client-supereco'"
            ).fetchone()["c"]
            if existing == 0:
                for imo, vname, vtype in company_seed:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO client_vessel_imos (client_id, imo, vessel_name, vessel_type, updated_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        ("client-supereco", imo, vname, vtype, now),
                    )
        for imo, vname, vtype, src in external_seed:
            conn.execute(
                """
                INSERT OR IGNORE INTO external_imo_cache (imo, vessel_name, vessel_type, source, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (imo, vname, vtype, src, now),
            )


def get_client_vessel_imos(client_id: str) -> Dict[str, Tuple[str, str]]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT imo, vessel_name, vessel_type FROM client_vessel_imos WHERE client_id = ? ORDER BY vessel_name",
            (client_id,),
        ).fetchall()
    return {r["imo"]: (r["vessel_name"], r["vessel_type"]) for r in rows}


def replace_client_vessel_imos(client_id: str, items: List[Tuple[str, str, str]]) -> int:
    """Replaces the client's Company Vessel IMO master list (uploaded by user)."""
    now = _utc_now()
    with _connect() as conn:
        conn.execute("DELETE FROM client_vessel_imos WHERE client_id = ?", (client_id,))
        count = 0
        for imo, vname, vtype in items:
            if not imo or not vname:
                continue
            conn.execute(
                """
                INSERT OR REPLACE INTO client_vessel_imos (client_id, imo, vessel_name, vessel_type, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (client_id, imo, vname, vtype or "Chemical Tanker", now),
            )
            count += 1
    return count


def get_external_imo(imo: str) -> Optional[Tuple[str, str, str]]:
    with _connect() as conn:
        row = conn.execute(
            "SELECT vessel_name, vessel_type, source FROM external_imo_cache WHERE imo = ?",
            (imo,),
        ).fetchone()
    if not row:
        return None
    return (row["vessel_name"], row["vessel_type"], row["source"])


def upsert_external_imo(imo: str, vessel_name: str, vessel_type: str, source: str = "vesselfinder") -> None:
    now = _utc_now()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO external_imo_cache (imo, vessel_name, vessel_type, source, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(imo) DO UPDATE SET
                vessel_name = excluded.vessel_name,
                vessel_type = excluded.vessel_type,
                source = excluded.source,
                updated_at = excluded.updated_at
            """,
            (imo, vessel_name, vessel_type or "Vessel", source, now),
        )
