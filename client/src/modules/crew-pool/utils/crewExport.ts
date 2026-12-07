import { format, parseISO, isValid } from 'date-fns';

export type ExportFormat = 'xlsx' | 'txt';
export const BLANK_RANK = '(Blanks)';

export const EXPORT_FIELDS = [
    { key: 'seafarerId', label: 'Seafarer ID' },
    { key: 'firstName', label: 'First Name' },
    { key: 'middleName', label: 'Middle Name' },
    { key: 'lastName', label: 'Last Name' },
    { key: 'rank', label: 'Rank' },
    { key: 'nationality', label: 'Nationality' },
    { key: 'gender', label: 'Gender' },
    { key: 'dateOfBirth', label: 'Date of Birth' },
    { key: 'placeOfBirth', label: 'Place of Birth' },
    { key: 'age', label: 'Age' },
    { key: 'vesselType', label: 'Vessel Type' },
    { key: 'manningAgent', label: 'Manning Agent' },
    { key: 'pool', label: 'Pool' },
    { key: 'currentStatus', label: 'Current Status' },
    { key: 'presentVessel', label: 'Present Vessel' },
    { key: 'signOnDate', label: 'Sign-On Date' },
    { key: 'reliefDueDate', label: 'Relief Due Date' },
    { key: 'nextAvailableDate', label: 'Next Available Date' },
    { key: 'mobileNumber', label: 'Mobile Number' },
    { key: 'emailAddress', label: 'Email Address' },
] as const;

export type ExportFieldKey = typeof EXPORT_FIELDS[number]['key'];
type ExportField = typeof EXPORT_FIELDS[number];

export interface CrewExportExtra {
    crewUuid: string;
    placeOfBirth: string;
    mobile: string;
    email: string;
    vesselTypes: string[];
}

export interface ExportRecord {
    number: number;
    lines: { label: string; value: string }[];
}

const formatExportDate = (value: any): string => {
    if (!value) return '';
    const date = typeof value === 'string' ? parseISO(value) : new Date(value);
    return isValid(date) ? format(date, 'dd-MMM-yyyy') : String(value);
};

function fieldValue(key: ExportFieldKey, row: any, extra: CrewExportExtra | undefined, getVesselName: (id: string) => string | undefined): string {
    switch (key) {
        case 'seafarerId': return row.employeeId || '';
        case 'firstName': return row.firstName || '';
        case 'middleName': return row.middleName || '';
        case 'lastName': return row.familyName || '';
        case 'rank': return row.presentRank || '';
        case 'nationality': return row.nationality || '';
        case 'gender': return row.gender || '';
        case 'dateOfBirth': return formatExportDate(row.dob);
        case 'placeOfBirth': return extra?.placeOfBirth || '';
        case 'age': {
            const n = Number(row.age);
            return row.age === '' || row.age == null || isNaN(n) ? '' : String(n);
        }
        case 'vesselType': return (extra?.vesselTypes || []).join(', ');
        case 'manningAgent': return row.manningAgent || '';
        case 'pool': return row.crewPool || '';
        case 'currentStatus': return row.status || '';
        case 'presentVessel': return row.presentVessel ? (getVesselName(row.presentVessel) || row.presentVessel) : '';
        case 'signOnDate': return formatExportDate(row.signOnDate);
        case 'reliefDueDate': return formatExportDate(row.reliefDue);
        case 'nextAvailableDate': return formatExportDate(row.nextAvailability);
        case 'mobileNumber': return extra?.mobile || '';
        case 'emailAddress': return extra?.email || '';
    }
}

export function buildExportRecords(rows: any[], extras: CrewExportExtra[], fields: readonly ExportField[], getVesselName: (id: string) => string | undefined): ExportRecord[] {
    const byUuid = new Map(extras.map(e => [e.crewUuid, e]));
    return rows.map((row, i) => ({
        number: i + 1,
        lines: fields.map(f => ({ label: f.label, value: fieldValue(f.key, row, byUuid.get(row.crewUuid), getVesselName) })),
    }));
}

/** One section per crew: number line, one field per line, one empty line after each section. */
export function buildTextExport(records: ExportRecord[]): string {
    return records
        .map(r => [`${r.number}.`, ...r.lines.map(l => `${l.label}: ${l.value}`)].join('\r\n'))
        .join('\r\n\r\n') + '\r\n';
}

/** Bordered 3-column block per crew (number | field | value), one empty row between sections. */
export async function buildExcelExport(records: ExportRecord[]): Promise<Blob> {
    const mod: any = await import('exceljs');
    const ExcelJS = mod.default ?? mod;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Crew Export');
    sheet.columns = [{ width: 6 }, { width: 28 }, { width: 45 }];
    const thin = { style: 'thin' };
    const border = { top: thin, left: thin, bottom: thin, right: thin };
    let rowIndex = 1;
    records.forEach(record => {
        record.lines.forEach((line, i) => {
            const row = sheet.getRow(rowIndex++);
            row.getCell(1).value = i === 0 ? record.number : null;
            row.getCell(1).font = { bold: true };
            row.getCell(2).value = line.label;
            row.getCell(3).value = line.value;
            [1, 2, 3].forEach(c => {
                row.getCell(c).border = border;
                row.getCell(c).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
            });
        });
        rowIndex++; // one empty row after each section
    });
    const buffer = await workbook.xlsx.writeBuffer();
    return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export const exportFileName = (fileType: ExportFormat): string =>
    `Crew_Export_${format(new Date(), 'dd-MMM-yyyy')}.${fileType}`;
