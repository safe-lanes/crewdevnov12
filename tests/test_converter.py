from __future__ import annotations

from pathlib import Path
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.main import app


def test_health_and_seeded_clients():
    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

        clients = client.get("/api/clients").json()
        ids = {c["id"] for c in clients}
        assert "client-oceanic" in ids
        assert "client-pacific" in ids

        # Verify the two clients have distinct SAIL masters (different vessels & training codes)
        m_ocn = client.get("/api/clients/client-oceanic/masters").json()
        m_pac = client.get("/api/clients/client-pacific/masters").json()
        ocn_vessels = {v["code"] for v in m_ocn["vessels"]}
        pac_vessels = {v["code"] for v in m_pac["vessels"]}
        assert ocn_vessels.isdisjoint(pac_vessels)


def test_client_a_clean_end_to_end():
    with TestClient(app) as client:
        res = client.post("/api/clients/client-oceanic/analyze-sample/client_a_clean")
        assert res.status_code == 200
        data = res.json()
        assert data["profile"]["client_id"] == "client-oceanic"

        conv = client.post(
            "/api/clients/client-oceanic/convert",
            json={"file_id": data["file_id"], "profile": data["profile"]},
        )
        assert conv.status_code == 200
        result = conv.json()
        assert result["total_crew"] == 3
        assert result["total_licenses"] == 4
        assert result["total_trainings"] == 4
        assert result["error_count"] == 0

        # Download and inspect the generated SAIL Excel workbook
        dl = client.get(result["sail_download_url"])
        assert dl.status_code == 200
        tmp = Path("generated_artifacts/_test_a.xlsx")
        tmp.write_bytes(dl.content)
        wb = load_workbook(tmp)
        assert wb.sheetnames == ["Crew", "Licenses", "Trainings"]
        assert wb["Crew"].max_row == 4  # 1 header + 3 crew
        assert wb["Crew"].cell(2, 7).value == "14-May-1982"  # DD-MMM-YYYY format
        wb.close()
        tmp.unlink(missing_ok=True)


def test_client_b_messy_headers_and_unmapped_course():
    with TestClient(app) as client:
        res = client.post("/api/clients/client-oceanic/analyze-sample/client_b_messy")
        assert res.status_code == 200
        data = res.json()
        profile = data["profile"]

        # Header row 4 should be detected on Crew_Export despite 3 banner rows
        crew_sheet = next(s for s in profile["sheets"] if s["sheet_name"] == "Crew_Export")
        assert crew_sheet["header_row"] == 4
        assert crew_sheet["role"] == "crew"

        # "Internal Company Orientation" should be flagged as unmapped
        trn_entries = profile["value_mappings"]["trainings"]
        unmapped = [e for e in trn_entries if e["source_value"] == "Internal Company Orientation"]
        assert len(unmapped) == 1
        assert unmapped[0]["confidence"] == "unmapped"

        conv = client.post(
            "/api/clients/client-oceanic/convert",
            json={"file_id": data["file_id"], "profile": profile},
        )
        assert conv.status_code == 200
        result = conv.json()
        assert result["total_crew"] == 3
        assert result["total_licenses"] == 3
        # 3 valid trainings exported, 1 unmapped flagged as error in Exception Report
        assert result["total_trainings"] == 3
        assert result["error_count"] == 1

        # Re-analyzing the same file for the same client reuses the saved profile
        res2 = client.post("/api/clients/client-oceanic/analyze-sample/client_b_messy")
        assert res2.status_code == 200
        assert res2.json()["profile"]["reused_saved_profile"] is True


def test_client_c_wide_unpivot_for_pacific_masters():
    with TestClient(app) as client:
        res = client.post("/api/clients/client-pacific/analyze-sample/client_c_wide")
        assert res.status_code == 200
        data = res.json()
        profile = data["profile"]

        matrix_sheet = profile["sheets"][0]
        assert matrix_sheet["role"] == "crew_wide"
        assert matrix_sheet["layout"] == "wide"
        assert len(matrix_sheet["wide_columns"]) == 5

        conv = client.post(
            "/api/clients/client-pacific/convert",
            json={"file_id": data["file_id"], "profile": profile},
        )
        assert conv.status_code == 200
        result = conv.json()
        assert result["total_crew"] == 3
        # W-201 (3 lic, 2 trn) + W-202 (3 lic, 2 trn) + W-203 (1 lic, 1 trn)
        assert result["total_licenses"] == 7
        assert result["total_trainings"] == 5
        assert result["error_count"] == 0


def test_supereco_real_sail_template_import_and_export():
    with TestClient(app) as client:
        clients = client.get("/api/clients").json()
        supereco = next((c for c in clients if c["id"] == "client-supereco"), None)
        assert supereco is not None
        assert supereco["sail_template_filename"] == "SAIL_Crew_Import_Template_SuperEco.xlsx"

        masters = client.get("/api/clients/client-supereco/masters").json()
        assert len(masters["vessels"]) == 16
        assert len(masters["ranks"]) == 24
        assert len(masters["manning_agents"]) == 14
        assert len(masters["nationalities"]) == 243
        assert len(masters["trainings"]) == 97
        assert len(masters["licenses"]) == 24

        # Convert Client A into SuperEco's real 14-sheet SAIL workbook
        res = client.post("/api/clients/client-supereco/analyze-sample/client_a_clean")
        assert res.status_code == 200
        data = res.json()
        # Verify "Basic Safety" / "STCW Basic Safety" maps to SuperEco's real training master SA005
        trn_maps = {m["source_value"]: m for m in data["profile"]["value_mappings"]["trainings"]}
        assert trn_maps["Basic Safety"]["sail_code"] == "SA005"
        assert trn_maps["Adv Fire Fighting"]["sail_code"] == "SA006"

        conv = client.post(
            "/api/clients/client-supereco/convert",
            json={"file_id": data["file_id"], "profile": data["profile"]},
        )
        assert conv.status_code == 200
        result = conv.json()
        assert result["total_crew"] == 3
        assert result["total_trainings"] == 4

        dl = client.get(result["sail_download_url"])
        assert dl.status_code == 200
        tmp = Path("generated_artifacts/_test_supereco.xlsx")
        tmp.write_bytes(dl.content)
        wb = load_workbook(tmp)
        assert "Instructions & Reference" in wb.sheetnames
        assert "Crew Details" in wb.sheetnames
        assert "Licenses & Certificates" in wb.sheetnames
        assert "Training Courses" in wb.sheetnames
        assert "Travel Documents" in wb.sheetnames
        assert wb["Crew Details"].cell(2, 1).value == "CRW-001"
        assert wb["Training Courses"].cell(2, 2).value == "Basic Safety Training"
        assert wb["Training Courses"].cell(2, 7).value == "CRW-001-T1_Basic Safety Training"
        assert wb["Travel Documents"].cell(2, 7).value == "CRW-001-D1_Passport"
        wb.close()
        tmp.unlink(missing_ok=True)
