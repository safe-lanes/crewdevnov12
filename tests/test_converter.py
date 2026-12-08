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


def test_smart_cross_routing_training_in_licenses_and_vice_versa():
    from openpyxl import Workbook

    wb = Workbook()
    ws_crew = wb.active
    ws_crew.title = "Crew"
    ws_crew.append(["Crew ID", "Surname", "Given Name", "Rank", "Nationality", "DOB", "Vessel"])
    ws_crew.append(["SE-101", "Patel", "Rohan", "2nd Engineer", "Indian", "1990-04-12", "Aldebaran"])

    # Client accidentally copied Trainings (PST, AFF) into Licenses sheet alongside a real License
    ws_lic = wb.create_sheet("Licenses")
    ws_lic.append(["Crew ID", "License Type", "Doc No", "Issue Date", "Expiry Date", "Authority"])
    ws_lic.append(["SE-101", "DCE_Oil_Operation", "DCE-001", "2023-01-10", "2028-01-10", "Liberia"])
    ws_lic.append(["SE-101", "PST", "PST-999", "2024-02-01", "2029-02-01", "Maritime Academy"])
    ws_lic.append(["SE-101", "Advanced Fire Fighting", "AFF-888", "2024-03-01", "2029-03-01", "Maritime Academy"])

    # Client accidentally copied a License (COC 2nd Engineer) into Trainings sheet
    ws_trn = wb.create_sheet("Trainings")
    ws_trn.append(["Crew ID", "Course Name", "Cert No", "Completion Date", "Expiry Date", "Training Center"])
    ws_trn.append(["SE-101", "COC 2nd Engineer", "COC-2E-55", "2022-05-01", "2027-05-01", "DG Shipping"])
    ws_trn.append(["SE-101", "Basic Safety Training", "BST-111", "2024-01-15", "2029-01-15", "Maritime Academy"])

    sample_path = Path("generated_artifacts/_test_cross_route_input.xlsx")
    sample_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(sample_path)

    try:
        with TestClient(app) as client:
            with sample_path.open("rb") as f:
                res = client.post(
                    "/api/clients/client-supereco/analyze",
                    files={"file": ("cross_route.xlsx", f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
                )
            assert res.status_code == 200
            data = res.json()
            lic_maps = {m["source_value"]: m for m in data["profile"]["value_mappings"]["licenses"]}
            trn_maps = {m["source_value"]: m for m in data["profile"]["value_mappings"]["trainings"]}

            # PST & Advanced Fire Fighting in Licenses should auto-route to Trainings!
            assert lic_maps["PST"]["target_category"] == "trainings"
            assert lic_maps["PST"]["sail_code"] == "SA001"
            assert lic_maps["Advanced Fire Fighting"]["target_category"] == "trainings"
            assert lic_maps["Advanced Fire Fighting"]["sail_code"] == "SA006"
            assert lic_maps["DCE_Oil_Operation"]["target_category"] == "licenses"
            assert lic_maps["DCE_Oil_Operation"]["sail_code"] == "LIC001"

            # COC 2nd Engineer in Trainings should auto-route to Licenses!
            assert trn_maps["COC 2nd Engineer"]["target_category"] == "licenses"
            assert trn_maps["COC 2nd Engineer"]["sail_code"] == "LIC011"
            assert trn_maps["Basic Safety Training"]["target_category"] == "trainings"
            assert trn_maps["Basic Safety Training"]["sail_code"] == "SA005"

            # Convert and verify final SuperEco 14-sheet workbook places rows in the RIGHT sheets
            conv = client.post(
                "/api/clients/client-supereco/convert",
                json={"file_id": data["file_id"], "profile": data["profile"]},
            )
            assert conv.status_code == 200
            result = conv.json()
            assert result["total_crew"] == 1
            assert result["total_licenses"] == 2  # DCE_Oil_Operation + rerouted COC 2nd Engineer
            assert result["total_trainings"] == 3  # BST + rerouted PST + rerouted AFF
            assert result["rerouted_count"] == 3
            assert result["error_count"] == 0

            dl = client.get(result["sail_download_url"])
            out_path = Path("generated_artifacts/_test_cross_route_out.xlsx")
            out_path.write_bytes(dl.content)
            out_wb = load_workbook(out_path)
            lic_names = [out_wb["Licenses & Certificates"].cell(r, 2).value for r in (2, 3)]
            trn_names = [out_wb["Training Courses"].cell(r, 2).value for r in (2, 3, 4)]
            assert set(lic_names) == {"DCE_Oil_Operation", "COC 2nd Engineer"}
            assert set(trn_names) == {
                "Personal Survival Techniques (PST)",
                "Advanced Fire Fighting (AFF)",
                "Basic Safety Training",
            }
            out_wb.close()
            out_path.unlink(missing_ok=True)
    finally:
        sample_path.unlink(missing_ok=True)


def test_supereco_real_batch_5212_and_7725_end_to_end():
    with TestClient(app) as client:
        an = client.post("/api/clients/client-supereco/supereco/analyze-sample-batch")
        assert an.status_code == 200
        batch = an.json()
        assert batch["crew_count"] == 2
        assert batch["crew_ids"] == ["5212", "7725"]
        assert batch["total_services"] == 37
        assert batch["unknown_imos"] == []
        # Majority of unique certificate types should auto-map at high confidence
        assert batch["auto_mapped_high"] >= 40

        conv = client.post(
            "/api/clients/client-supereco/supereco/convert-batch",
            json={"batch_id": batch["batch_id"], "rules": batch["rules"]},
        )
        assert conv.status_code == 200
        result = conv.json()
        assert result["total_crew"] == 2
        assert result["error_count"] == 0
        assert result["warning_count"] == 0

        dl = client.get(result["sail_download_url"])
        assert dl.status_code == 200
        out_path = Path("generated_artifacts/_test_supereco_5212_7725.xlsx")
        out_path.write_bytes(dl.content)
        wb = load_workbook(out_path, data_only=True)
        try:
            # 1. Crew Details: exact DOB, Nationality, Rank, Date of Recruitment (COMPANY vessels only!), and NO literal 'NULL'
            ws_crew = wb["Crew Details"]
            hdr = {ws_crew.cell(1, c).value: c for c in range(1, ws_crew.max_column + 1)}
            assert ws_crew.cell(2, hdr["Employee ID"]).value == "5212"
            assert ws_crew.cell(2, hdr["First Name"]).value == "ADAM"
            assert ws_crew.cell(2, hdr["Date of Birth"]).value == "20-Jul-1987"
            assert ws_crew.cell(2, hdr["Nationality"]).value == "Polish"
            assert ws_crew.cell(2, hdr["Present Rank / Designation"]).value == "Master"
            assert ws_crew.cell(2, hdr["Date of Recruitment"]).value == "28-Jan-2018"  # Earliest COMPANY vessel (Superba), ignoring External 2009-2017!
            assert ws_crew.cell(2, hdr["Middle Name"]).value is None  # 'NULL' cleaned!

            assert ws_crew.cell(3, hdr["Employee ID"]).value == "7725"
            assert ws_crew.cell(3, hdr["Date of Birth"]).value == "21-Jul-1983"
            assert ws_crew.cell(3, hdr["Nationality"]).value == "Greek"
            assert ws_crew.cell(3, hdr["Date of Recruitment"]).value == "15-Mar-2018"  # Earliest COMPANY vessel (Nicos Tomasos)

            # 2. Travel Visas: USA VISA auto-detected C1/D visa type
            ws_visa = wb["Travel Visas"]
            assert ws_visa.cell(2, 1).value == "7725"
            assert ws_visa.cell(2, 2).value == "United States"
            assert ws_visa.cell(2, 3).value == "C1/D"
            assert ws_visa.cell(2, 7).value == "7725-CERT-51095"

            # 3. Licenses & Certificates: includes Diploma MASTER (COC Master) + GMDSS + DCE endorsements
            ws_lic = wb["Licenses & Certificates"]
            lic_names = [ws_lic.cell(r, 2).value for r in range(2, ws_lic.max_row + 1) if ws_lic.cell(r, 1).value]
            assert "COC Master" in lic_names
            assert "GMDSS" in lic_names
            assert "DCE_Chem_Management" in lic_names
            assert "DCE_Oil_Management" in lic_names
            assert len(lic_names) == 14  # 12 from manual + 2 fixed MASTER Diplomas!

            # 4. Sea Service History: all 37 contracts resolved from Fleet IMOs
            ws_ss = wb["Sea Service History"]
            ss_rows = [ws_ss.cell(r, 3).value for r in range(2, ws_ss.max_row + 1) if ws_ss.cell(r, 1).value]
            assert len(ss_rows) == 37
            assert ss_rows[0] == "Gemma"
            assert ss_rows[1] == "Theanoula"
            assert ws_ss.cell(2, 11).value == "5212-SERVICE-01"

            # 5. Training Courses: typos normalized to official SuperEco 97-training master
            ws_trn = wb["Training Courses"]
            trn_names = {ws_trn.cell(r, 2).value for r in range(2, ws_trn.max_row + 1) if ws_trn.cell(r, 1).value}
            assert "Advanced Fire Fighting (AFF)" in trn_names
            assert "Proficiency in Survival Craft & Rescue Boats (PSCRB)" in trn_names
            assert "Basic Safety Training" in trn_names
            assert "Advanced Training for Chemical Tanker Cargo Operations" in trn_names
            assert "MASTER" not in trn_names  # Fixed: Diploma MASTER moved to Licenses!

            # 6. Verify dummy example row (Row 2) is cleared from ALL unpopulated data sheets too
            for empty_sheet in [
                "Children Details",
                "Emergency Contact",
                "Education Details",
                "Pre-Joining Medicals",
                "Doctor Visits",
                "Briefings",
                "De-briefings",
            ]:
                ws_empty = wb[empty_sheet]
                row2_vals = [ws_empty.cell(2, c).value for c in range(1, ws_empty.max_column + 1)]
                assert all(v is None for v in row2_vals), f"Row 2 not cleared on {empty_sheet}: {row2_vals}"
        finally:
            wb.close()
            out_path.unlink(missing_ok=True)


def test_rule1_external_imo_live_lookup_and_rule3_smart_misfiled_classification():
    from app.services.imo_lookup import resolve_vessel_imo
    from app.services.supereco_converter import _classify_certificate

    with TestClient(app) as client:
        # 1. Company vessel IMO resolves as Company
        res_comp = resolve_vessel_imo("client-supereco", "9808314", allow_live_web=False)
        assert res_comp[0] == "Company"
        assert res_comp[1] == "Gemma"

        # 2. External IMO outside Company list resolves via live maritime lookup (or cache) & marks External
        res_ext = resolve_vessel_imo("client-supereco", "9321483", allow_live_web=True)
        assert res_ext[0] == "External"
        assert res_ext[1] != "" and res_ext[1] != "IMO 9321483"

        # 3. Company Vessel IMOs API endpoint works
        v_resp = client.get("/api/clients/client-supereco/vessel-imos")
        assert v_resp.status_code == 200
        assert v_resp.json()["count"] >= 9

        # 4. Smart Rule 3: misfiled Visa, Passport/Medical, License, and Training all route to exact SAIL sheets
        masters = client.get("/api/clients/client-supereco/masters").json()
        from app.models.schemas import ClientMasterPack
        mp = ClientMasterPack.model_validate(masters)

        r_visa = _classify_certificate("Certificates", "SCHENGEN VISA", mp, {})
        assert r_visa.dest_sheet == "Travel Visas"
        assert r_visa.sail_name == "Schengen"

        r_med = _classify_certificate("Other Certificates", "ENG1 Medical Fitness", mp, {})
        assert r_med.dest_sheet == "Travel Documents"

        r_pass = _classify_certificate("Certificates", "SEAFARER PASSPORT", mp, {})
        assert r_pass.dest_sheet == "Travel Documents"

        r_lic = _classify_certificate("Certificates", "GOC RADIO OPERATOR", mp, {})
        assert r_lic.dest_sheet == "Licenses & Certificates"
        assert r_lic.sail_code == "LIC021"

        r_trn = _classify_certificate("Diplomas", "Advanced Fire Fighting (AFF)", mp, {})
        assert r_trn.dest_sheet == "Training Courses"
        assert r_trn.sail_code == "SA006"


def test_supereco_single_combined_multicrew_file_matches_separate_files():
    """Verifies that uploading 1 combined multi-crew SuperEco .xlsx isolates Date of Recruitment and Service Refs per Unique sf ID."""
    from openpyxl import Workbook

    wb_5212 = load_workbook("sample_data/Seafarer_Code_5212.xlsx", data_only=True)
    wb_7725 = load_workbook("sample_data/Seafarer_Code_7725.xlsx", data_only=True)
    combined = Workbook()
    combined.remove(combined.active)

    sheet_pairs = [
        ("Crew", "Crew", "crew"),
        ("Certificates", "Certificates", "Certificates"),
        ("Services (Contracts)", "Services (Contracts)", "Services(Contracts)"),
    ]
    for target_name, s1, s2 in sheet_pairs:
        ws = combined.create_sheet(target_name)
        rows1 = list(wb_5212[s1].iter_rows(values_only=True))
        rows2 = list(wb_7725[s2].iter_rows(values_only=True))
        ws.append(list(rows1[0]))
        for r in rows1[1:]:
            if any(v is not None for v in r):
                ws.append(list(r))
        for r in rows2[1:]:
            if any(v is not None for v in r):
                ws.append(list(r))

    wb_5212.close()
    wb_7725.close()
    combined_path = Path("generated_artifacts/_test_supereco_combined_2crew.xlsx")
    combined.save(combined_path)

    try:
        with TestClient(app) as client:
            with combined_path.open("rb") as f:
                an = client.post(
                    "/api/clients/client-supereco/supereco/analyze-batch",
                    files=[("files", ("combined_100crew.xlsx", f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))],
                )
            assert an.status_code == 200
            batch = an.json()
            assert batch["crew_count"] == 2
            assert set(batch["crew_ids"]) == {"5212", "7725"}

            conv = client.post(
                "/api/clients/client-supereco/supereco/convert-batch",
                json={"batch_id": batch["batch_id"], "rules": batch["rules"]},
            )
            assert conv.status_code == 200
            res = conv.json()
            assert res["total_crew"] == 2
            assert res["error_count"] == 0

            dl = client.get(res["sail_download_url"])
            out_path = Path("generated_artifacts/_test_supereco_combined_out.xlsx")
            out_path.write_bytes(dl.content)
            wb = load_workbook(out_path, data_only=True)
            try:
                ws_crew = wb["Crew Details"]
                hdr = {ws_crew.cell(1, c).value: c for c in range(1, ws_crew.max_column + 1)}
                rec_by_id = {
                    ws_crew.cell(r, hdr["Employee ID"]).value: ws_crew.cell(r, hdr["Date of Recruitment"]).value
                    for r in (2, 3)
                }
                assert rec_by_id["5212"] == "28-Jan-2018"
                assert rec_by_id["7725"] == "15-Mar-2018"

                # Service sequence numbers reset cleanly per seafarer (5212-SERVICE-01..25 and 7725-SERVICE-01..12)
                ws_ss = wb["Sea Service History"]
                refs = [ws_ss.cell(r, 11).value for r in range(2, ws_ss.max_row + 1) if ws_ss.cell(r, 1).value]
                assert "5212-SERVICE-01" in refs
                assert "5212-SERVICE-25" in refs
                assert "7725-SERVICE-01" in refs
                assert "7725-SERVICE-12" in refs
            finally:
                wb.close()
                out_path.unlink(missing_ok=True)
    finally:
        combined_path.unlink(missing_ok=True)
