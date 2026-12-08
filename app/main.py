from __future__ import annotations

import shutil
import uuid
from pathlib import Path
from typing import Dict, List

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app.db import store
from app.models.schemas import (
    ClientMappingProfile,
    ClientMasterPack,
    ClientRecord,
    ConversionResult,
    CreateClientRequest,
    FileInspection,
)
from app.services.ai_mapper import DEFAULT_AI_MODEL, ai_is_configured, analyze_and_build_profile
from app.services.exporter import convert_and_export
from app.services.inspector import inspect_file
from app.services.sail_template_parser import parse_sail_master_csv, parse_sail_template
from app.services.sample_generator import SAMPLE_DIR, ensure_sample_files
from app.services.supereco_converter import (
    SuperEcoBatchAnalysis,
    SuperEcoCertRule,
    analyze_supereco_batch,
    convert_supereco_batch,
)

UPLOAD_DIR = Path("generated_artifacts/uploads")
STATIC_DIR = Path("app/static")

app = FastAPI(title="SAIL AI Data Converter (Phase 1)", version="1.0.0")


@app.on_event("startup")
def _on_startup() -> None:
    store.init_db()
    ensure_sample_files()
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


class AnalyzeResponse(BaseModel):
    file_id: str
    inspection: FileInspection
    profile: ClientMappingProfile


class ConvertRequest(BaseModel):
    file_id: str
    profile: ClientMappingProfile


class SuperEcoConvertRequest(BaseModel):
    batch_id: str
    rules: List[SuperEcoCertRule]


@app.get("/api/health")
def health() -> Dict[str, object]:
    return {
        "status": "ok",
        "ai_configured": ai_is_configured(),
        "ai_model": DEFAULT_AI_MODEL if ai_is_configured() else None,
        "engine": "openai" if ai_is_configured() else "local_fuzzy",
    }


@app.get("/api/clients", response_model=List[ClientRecord])
def api_list_clients() -> List[ClientRecord]:
    return store.list_clients()


@app.post("/api/clients", response_model=ClientRecord)
def api_create_client(req: CreateClientRequest) -> ClientRecord:
    try:
        return store.create_client(req.name, req.description)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not create client: {exc}") from exc


@app.get("/api/clients/{client_id}/masters", response_model=ClientMasterPack)
def api_get_masters(client_id: str) -> ClientMasterPack:
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client not found")
    return masters


@app.put("/api/clients/{client_id}/masters", response_model=ClientMasterPack)
def api_save_masters(client_id: str, masters: ClientMasterPack) -> ClientMasterPack:
    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    return store.save_client_masters(client_id, masters)


@app.post("/api/clients/{client_id}/upload-master-csv/{category}")
async def api_upload_master_csv(client_id: str, category: str, file: UploadFile = File(...)) -> Dict[str, object]:
    allowed = {"vessels", "ranks", "nationalities", "trainings", "licenses", "manning_agents"}
    if category not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid master category: {category}")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client not found")
    filename = file.filename or f"{category}.csv"
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Master import file must be a .csv file")

    store.TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    dest = store.TEMPLATES_DIR / f"{client_id}_{category}_{Path(filename).name}"
    dest.write_bytes(await file.read())

    items = parse_sail_master_csv(dest, category)
    setattr(masters, category, items)
    store.save_client_masters(client_id, masters)
    return {"category": category, "imported_count": len(items), "masters": masters}


@app.get("/api/clients/{client_id}/vessel-imos")
def api_get_vessel_imos(client_id: str) -> Dict[str, object]:
    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    imos = store.get_client_vessel_imos(client_id)
    return {
        "count": len(imos),
        "vessels": [
            {"imo": imo, "vessel_name": vname, "vessel_type": vtype}
            for imo, (vname, vtype) in imos.items()
        ],
    }


@app.post("/api/clients/{client_id}/upload-vessel-imos")
async def api_upload_vessel_imos(client_id: str, file: UploadFile = File(...)) -> Dict[str, object]:
    """Uploads a CSV or Excel list of Company Vessels with IMO numbers."""
    import csv
    import io
    from openpyxl import load_workbook
    from app.services.imo_lookup import normalize_imo

    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    filename = file.filename or "company_vessels.csv"
    raw_bytes = await file.read()
    rows: List[Dict[str, str]] = []

    if filename.lower().endswith(".csv"):
        text = raw_bytes.decode("utf-8-sig", errors="replace")
        reader = csv.DictReader(io.StringIO(text))
        for r in reader:
            rows.append({(k or "").strip().lower(): (v or "").strip() for k, v in r.items()})
    elif filename.lower().endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
        try:
            ws = wb.active
            data = list(ws.iter_rows(values_only=True))
            if data:
                hdrs = [str(c or "").strip().lower() for c in data[0]]
                for r in data[1:]:
                    rows.append({hdrs[i]: str(r[i] or "").strip() for i in range(min(len(hdrs), len(r)))})
        finally:
            wb.close()
    else:
        raise HTTPException(status_code=400, detail="Please upload a .csv or .xlsx file with IMO and Vessel Name columns")

    items: List[tuple] = []
    for r in rows:
        imo_raw = next((v for k, v in r.items() if "imo" in k and v), "")
        vname = next((v for k, v in r.items() if ("vessel" in k and "name" in k) or k in ("name", "vessel", "ship name") if v), "")
        vtype = next((v for k, v in r.items() if "type" in k and v), "Chemical Tanker")
        imo = normalize_imo(imo_raw)
        if imo and vname:
            items.append((imo, vname, vtype))

    if not items:
        raise HTTPException(status_code=400, detail="No valid rows found. Include columns like IMO, Vessel Name, and Vessel Type.")

    count = store.replace_client_vessel_imos(client_id, items)
    return {
        "imported_count": count,
        "vessels": [{"imo": i, "vessel_name": n, "vessel_type": t} for i, n, t in items],
    }


@app.post("/api/clients/{client_id}/upload-sail-template")
async def api_upload_sail_template(client_id: str, file: UploadFile = File(...)) -> Dict[str, object]:
    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    filename = file.filename or "SAIL_Template.xlsx"
    if not filename.lower().endswith(".xlsx"):
        raise HTTPException(status_code=400, detail="SAIL template must be an .xlsx file")

    store.TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    dest_path = store.TEMPLATES_DIR / f"{client_id}_{Path(filename).name}"
    dest_path.write_bytes(await file.read())

    masters, sheet_headers = parse_sail_template(dest_path)
    store.save_client_masters(client_id, masters)
    store.save_client_template(client_id, filename, str(dest_path))

    return {
        "client": store.get_client(client_id),
        "masters": masters,
        "sheets_detected": list(sheet_headers.keys()),
        "counts": {
            "vessels": len(masters.vessels),
            "ranks": len(masters.ranks),
            "manning_agents": len(masters.manning_agents),
            "nationalities": len(masters.nationalities),
            "trainings": len(masters.trainings),
            "licenses": len(masters.licenses),
            "extra_categories": len(masters.extra_masters),
        },
    }


@app.get("/api/samples")
def api_list_samples() -> List[Dict[str, str]]:
    ensure_sample_files()
    return [
        {
            "key": "client_a_clean",
            "label": "Client A — Clean 3-Tab Export (Oceanic)",
            "description": "Separate Seafarers, Certificates, and STCW_Courses tabs with standard headers.",
            "recommended_client": "client-oceanic",
        },
        {
            "key": "client_b_messy",
            "label": "Client B — Messy Legacy Export (Oceanic)",
            "description": "3 banner rows before headers on Row 4, combined Full Name, MM/DD/YYYY dates, and 1 unmapped internal course.",
            "recommended_client": "client-oceanic",
        },
        {
            "key": "client_c_wide",
            "label": "Client C — Wide Matrix Export (Pacific)",
            "description": "Single wide sheet where BST/AFF/COC/GMDSS/Medical expiry dates are separate columns that get unpivoted.",
            "recommended_client": "client-pacific",
        },
    ]


@app.post("/api/clients/{client_id}/analyze-sample/{sample_key}", response_model=AnalyzeResponse)
def api_analyze_sample(client_id: str, sample_key: str) -> AnalyzeResponse:
    client = store.get_client(client_id)
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")

    samples = ensure_sample_files()
    if sample_key not in samples or sample_key == "sail_template":
        raise HTTPException(status_code=404, detail="Sample file not found")

    src_path = samples[sample_key]
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    dest_path = UPLOAD_DIR / f"{uuid.uuid4().hex[:8]}_{src_path.name}"
    shutil.copy2(src_path, dest_path)

    inspection = inspect_file(dest_path, src_path.name)
    file_id = store.register_uploaded_file(client_id, src_path.name, str(dest_path), inspection.header_fingerprint)
    profile = analyze_and_build_profile(client_id, client.name, inspection, masters)
    return AnalyzeResponse(file_id=file_id, inspection=inspection, profile=profile)


@app.post("/api/clients/{client_id}/analyze", response_model=AnalyzeResponse)
async def api_analyze_upload(client_id: str, file: UploadFile = File(...)) -> AnalyzeResponse:
    client = store.get_client(client_id)
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")

    filename = file.filename or "upload.xlsx"
    suffix = Path(filename).suffix.lower()
    if suffix not in (".xlsx", ".csv"):
        raise HTTPException(status_code=400, detail="Only .xlsx and .csv files are supported in Phase 1")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    dest_path = UPLOAD_DIR / f"{uuid.uuid4().hex[:8]}_{Path(filename).name}"
    content = await file.read()
    dest_path.write_bytes(content)

    inspection = inspect_file(dest_path, filename)
    file_id = store.register_uploaded_file(client_id, filename, str(dest_path), inspection.header_fingerprint)
    profile = analyze_and_build_profile(client_id, client.name, inspection, masters)
    return AnalyzeResponse(file_id=file_id, inspection=inspection, profile=profile)


@app.post("/api/clients/{client_id}/supereco/analyze-sample-batch", response_model=SuperEcoBatchAnalysis)
def api_supereco_analyze_sample_batch(client_id: str) -> SuperEcoBatchAnalysis:
    client = store.get_client(client_id)
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")

    sample_paths = [
        ("Seafarer_Code_5212.xlsx", Path("sample_data/Seafarer_Code_5212.xlsx")),
        ("Seafarer_Code_7725.xlsx", Path("sample_data/Seafarer_Code_7725.xlsx")),
    ]
    missing = [str(p) for _, p in sample_paths if not p.exists()]
    if missing:
        raise HTTPException(status_code=404, detail=f"SuperEco sample files missing: {missing}")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    saved_entries: List[tuple[str, Path]] = []
    batch_files_meta: List[tuple[str, str]] = []
    for fname, src in sample_paths:
        dest = UPLOAD_DIR / f"{uuid.uuid4().hex[:8]}_{fname}"
        shutil.copy2(src, dest)
        saved_entries.append((fname, dest))
        batch_files_meta.append((fname, str(dest)))

    batch_id = store.register_uploaded_batch(client_id, batch_files_meta)
    return analyze_supereco_batch(batch_id, client_id, client.name, saved_entries, masters)


@app.post("/api/clients/{client_id}/supereco/analyze-batch", response_model=SuperEcoBatchAnalysis)
async def api_supereco_analyze_batch(client_id: str, files: List[UploadFile] = File(...)) -> SuperEcoBatchAnalysis:
    client = store.get_client(client_id)
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")
    if not files:
        raise HTTPException(status_code=400, detail="Upload at least one SuperEco seafarer .xlsx file")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    saved_entries: List[tuple[str, Path]] = []
    batch_files_meta: List[tuple[str, str]] = []
    for f in files:
        fname = f.filename or "seafarer.xlsx"
        if not fname.lower().endswith(".xlsx"):
            raise HTTPException(status_code=400, detail=f"SuperEco batch expects .xlsx files (got {fname})")
        dest = UPLOAD_DIR / f"{uuid.uuid4().hex[:8]}_{Path(fname).name}"
        dest.write_bytes(await f.read())
        saved_entries.append((fname, dest))
        batch_files_meta.append((fname, str(dest)))

    batch_id = store.register_uploaded_batch(client_id, batch_files_meta)
    return analyze_supereco_batch(batch_id, client_id, client.name, saved_entries, masters)


@app.post("/api/clients/{client_id}/supereco/convert-batch", response_model=ConversionResult)
def api_supereco_convert_batch(client_id: str, req: SuperEcoConvertRequest) -> ConversionResult:
    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")
    batch_files = store.get_uploaded_batch(req.batch_id)
    if not batch_files:
        raise HTTPException(status_code=404, detail="Batch session not found — please re-analyze")

    entries = [(fn, Path(fp)) for fn, fp in batch_files]
    return convert_supereco_batch(client_id, entries, req.rules, masters)


@app.put("/api/clients/{client_id}/profile", response_model=ClientMappingProfile)
def api_save_profile(client_id: str, profile: ClientMappingProfile) -> ClientMappingProfile:
    if not store.get_client(client_id):
        raise HTTPException(status_code=404, detail="Client not found")
    profile.client_id = client_id
    return store.save_profile(profile)


@app.post("/api/clients/{client_id}/convert", response_model=ConversionResult)
def api_convert(client_id: str, req: ConvertRequest) -> ConversionResult:
    client = store.get_client(client_id)
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
    masters = store.get_client_masters(client_id)
    if masters is None:
        raise HTTPException(status_code=404, detail="Client masters not found")

    file_rec = store.get_uploaded_file(req.file_id)
    if not file_rec:
        raise HTTPException(status_code=404, detail="Uploaded file session not found — please re-analyze")

    req.profile.client_id = client_id
    store.save_profile(req.profile)
    return convert_and_export(Path(file_rec["file_path"]), file_rec["filename"], req.profile, masters)


@app.get("/api/jobs/{job_id}/download/{kind}")
def api_download_job_file(job_id: str, kind: str) -> FileResponse:
    job = store.get_conversion_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Conversion job not found")
    _, sail_path, report_path = job
    if kind == "sail":
        path = Path(sail_path)
        download_name = "SAIL_Upload_Ready.xlsx"
    elif kind == "report":
        path = Path(report_path)
        download_name = "SAIL_Exception_Report.xlsx"
    else:
        raise HTTPException(status_code=400, detail="Unknown download kind")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Output file missing")
    return FileResponse(
        path=path,
        filename=download_name,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.get("/api/template/download")
def api_download_blank_template() -> FileResponse:
    samples = ensure_sample_files()
    return FileResponse(
        path=samples["sail_template"],
        filename="SAIL_Upload_Template.xlsx",
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
def serve_ui() -> HTMLResponse:
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        return HTMLResponse("<h1>SAIL AI Data Converter API is running</h1>")
    return HTMLResponse(index_file.read_text(encoding="utf-8"))
