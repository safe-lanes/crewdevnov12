from __future__ import annotations

from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

SAMPLE_DIR = Path("sample_data")
TEMPLATE_PATH = SAMPLE_DIR / "SAIL_Upload_Template.xlsx"

SAIL_CREW_HEADERS = [
    "Crew ID",
    "Surname",
    "Given Name",
    "Rank Code",
    "Rank Name",
    "Nationality",
    "Date of Birth",
    "Passport No",
    "Seaman Book No",
    "Vessel Code",
    "Vessel Name",
    "Sign On Date",
    "Relief Date",
    "Manning Agent",
]

SAIL_LICENSE_HEADERS = [
    "Crew ID",
    "License Code",
    "License Name",
    "License Number",
    "Issue Date",
    "Expiry Date",
    "Issuing Authority",
]

SAIL_TRAINING_HEADERS = [
    "Crew ID",
    "Training Code",
    "Training Name",
    "Certificate Number",
    "Completion Date",
    "Expiry Date",
    "Training Center",
]


def _style_header_row(ws, headers, fill_hex="1D4ED8"):
    fill = PatternFill(start_color=fill_hex, end_color=fill_hex, fill_type="solid")
    font = Font(color="FFFFFF", bold=True, size=10)
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = fill
        cell.font = font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[cell.column_letter].width = max(16, len(headers[col_idx - 1]) + 4)
    ws.freeze_panes = "A2"


def generate_sail_template() -> Path:
    SAMPLE_DIR.mkdir(parents=True, exist_ok=True)
    wb = Workbook()

    ws_crew = wb.active
    ws_crew.title = "Crew"
    _style_header_row(ws_crew, SAIL_CREW_HEADERS, "1E40AF")

    ws_lic = wb.create_sheet("Licenses")
    _style_header_row(ws_lic, SAIL_LICENSE_HEADERS, "0F766E")

    ws_trn = wb.create_sheet("Trainings")
    _style_header_row(ws_trn, SAIL_TRAINING_HEADERS, "6D28D9")

    wb.save(TEMPLATE_PATH)
    return TEMPLATE_PATH


def _generate_client_a_clean() -> Path:
    path = SAMPLE_DIR / "client_a_clean.xlsx"
    wb = Workbook()

    ws1 = wb.active
    ws1.title = "Seafarers"
    ws1.append([
        "Emp Code", "Last Name", "First Name", "Rank", "Country",
        "DOB", "Passport", "CDC No", "Vessel", "Joined Date", "Contract End", "Agent"
    ])
    ws1.append(["CRW-001", "KYAW", "KYAW", "Master", "Myanmar", "1982-05-14", "MM784512", "SB-99101", "Oceanic Pioneer", "2026-03-01", "2026-09-01", "Yangon Seafarers"])
    ws1.append(["CRW-002", "PATEL", "RAVI", "Chief Officer", "India", "1987-11-22", "IN654321", "SB-99102", "Oceanic Pioneer", "2026-04-01", "2026-10-01", "Mumbai Maritime"])
    ws1.append(["CRW-003", "REYES", "EDGAR", "Able Seaman", "Philippines", "1994-02-09", "PH332211", "SB-99103", "Oceanic Horizon", "2026-05-15", "2026-11-15", "Manila Crew"])

    ws2 = wb.create_sheet("Certificates")
    ws2.append(["Emp Code", "License Type", "Doc No", "Issued", "Valid Until", "Authority"])
    ws2.append(["CRW-001", "COC Master", "COC-MM-8821", "2023-01-10", "2028-01-10", "DMA Myanmar"])
    ws2.append(["CRW-001", "GMDSS GOC", "GOC-8821", "2023-02-01", "2028-02-01", "DMA Myanmar"])
    ws2.append(["CRW-002", "COC Deck", "COC-IN-5512", "2024-06-01", "2029-06-01", "DG Shipping India"])
    ws2.append(["CRW-003", "Medical Fitness", "MED-PH-4401", "2026-01-05", "2028-01-05", "DOH Manila"])

    ws3 = wb.create_sheet("STCW_Courses")
    ws3.append(["Emp Code", "Course Name", "Cert No", "Completed", "Expires", "Institute"])
    ws3.append(["CRW-001", "STCW Basic Safety", "BST-001", "2022-08-12", "2027-08-12", "Yangon Maritime Academy"])
    ws3.append(["CRW-001", "Bridge Resource Management", "BRM-001", "2023-03-10", "2028-03-10", "Singapore Maritime Inst"])
    ws3.append(["CRW-002", "Adv Fire Fighting", "AFF-002", "2024-01-20", "2029-01-20", "Mumbai Training Center"])
    ws3.append(["CRW-003", "Basic Safety", "BST-003", "2025-04-15", "2030-04-15", "Manila Maritime School"])

    wb.save(path)
    return path


def _generate_client_b_messy() -> Path:
    path = SAMPLE_DIR / "client_b_messy.xlsx"
    wb = Workbook()

    ws1 = wb.active
    ws1.title = "Crew_Export"
    ws1.append(["OCEANIC MARITIME - LEGACY CREW SYSTEM EXPORT"])
    ws1.append(["Generated: 08-Dec-2026 | Confidential"])
    ws1.append([])
    ws1.append([
        "Crew No", "Full Name", "Position", "Nation", "Birth Date",
        "Passport #", "Seaman Book", "Ship", "Sign-On", "Relief", "Manning Office"
    ])
    ws1.append(["M-101", "SANTOS, MARCO", "Capt", "Philippines", "03/18/1980", "PH900111", "CDC-101", "OCN Pioneer", "04/01/2026", "10/01/2026", "MCS"])
    ws1.append(["M-102", "LIN, WEI", "Ch Eng", "China", "07/25/1984", "CN800222", "CDC-102", "OCN Horizon", "05/10/2026", "11/10/2026", "Manila Crew"])
    ws1.append(["M-103", "MENDIS, DIMUTH", "C/O", "Sri Lanka", "11/02/1989", "LK700333", "CDC-103", "Oceanic Crest", "06/01/2026", "12/01/2026", "MMA"])

    ws2 = wb.create_sheet("Training_Log")
    ws2.append(["LEGACY TRAINING EXPORT"])
    ws2.append([])
    ws2.append(["Crew No", "Training Title", "Certificate #", "Date Done", "Valid Till", "Center"])
    ws2.append(["M-101", "Basic Safety", "TRN-901", "01/15/2023", "01/15/2028", "Manila Academy"])
    ws2.append(["M-101", "Ship Security", "TRN-902", "02/20/2023", "02/20/2028", "Manila Academy"])
    ws2.append(["M-102", "Adv Fire", "TRN-903", "05/12/2024", "05/12/2029", "Shanghai Maritime"])
    ws2.append(["M-103", "Internal Company Orientation", "TRN-904", "05/25/2026", "05/25/2027", "Head Office"])

    ws3 = wb.create_sheet("License_Log")
    ws3.append(["Crew No", "Document", "Number", "Issue", "Expiry", "Flag / Authority"])
    ws3.append(["M-101", "Master Unlimited", "COC-991", "01/01/2024", "01/01/2029", "MARINA"])
    ws3.append(["M-102", "COC Chief Eng", "COC-992", "03/15/2023", "03/15/2028", "MSA China"])
    ws3.append(["M-103", "Panama Endorsement", "PA-993", "06/01/2025", "06/01/2030", "AMP Panama"])

    wb.save(path)
    return path


def _generate_client_c_wide() -> Path:
    path = SAMPLE_DIR / "client_c_wide.xlsx"
    wb = Workbook()

    ws = wb.active
    ws.title = "Crew_Matrix"
    ws.append([
        "Crew ID", "Surname", "Given Name", "Rank", "Nationality", "DOB",
        "Passport No", "Vessel", "Sign On", "Relief Date",
        "BST Expiry", "AFF Expiry", "COC Expiry", "GMDSS Expiry", "Medical Expiry"
    ])
    ws.append([
        "W-201", "KUMAR", "ARJUN", "Master", "India", "15-Aug-1981",
        "IN112233", "Pacific Star", "01-Mar-2026", "01-Sep-2026",
        "12-Jan-2028", "20-Mar-2029", "10-Jun-2029", "10-Jun-2029", "01-Feb-2028"
    ])
    ws.append([
        "W-202", "DE LA CRUZ", "JUAN", "Chief Officer", "Philippines", "22-Apr-1988",
        "PH445566", "Pacific Voyager", "15-Apr-2026", "15-Oct-2026",
        "05-May-2028", "18-Jul-2028", "30-Nov-2029", "30-Nov-2029", "15-Mar-2027"
    ])
    ws.append([
        "W-203", "HTOO", "SOE", "Able Seaman", "Myanmar", "09-Nov-1995",
        "MM778899", "Pacific Star", "10-May-2026", "10-Nov-2026",
        "01-Sep-2027", "", "", "", "10-Apr-2028"
    ])

    wb.save(path)
    return path


def ensure_sample_files() -> dict[str, Path]:
    SAMPLE_DIR.mkdir(parents=True, exist_ok=True)
    return {
        "sail_template": generate_sail_template(),
        "client_a_clean": _generate_client_a_clean(),
        "client_b_messy": _generate_client_b_messy(),
        "client_c_wide": _generate_client_c_wide(),
    }
