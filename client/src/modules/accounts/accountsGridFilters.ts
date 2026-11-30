import type { ColDef, ValueGetterParams } from "ag-grid-community";
import { formatDate } from "./accountsFormat";

/**
 * Column-filter options for Accounts main grids: each option is exactly the
 * text the cell displays (Yes/No for true/false; empty cells → "(Blanks)").
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const DISPLAY_DATE = /^(\d{2})-([A-Z][a-z]{2})-(\d{4})$/;
const DISPLAY_PERIOD = /^([A-Z][a-z]{2})-(\d{4})$/;
const DISPLAY_NUMBER = /^-?[\d,]*\.?\d+%?$/;

function displayText(p: ValueGetterParams): string | null {
  if (!p.node) return null;
  const raw = p.api.getCellValue({ rowNode: p.node, colKey: p.column });
  if (typeof raw === "boolean") return raw ? "Yes" : "No";
  const shown = p.api.getCellValue({ rowNode: p.node, colKey: p.column, useFormatter: true });
  const text = shown == null ? "" : String(shown).trim();
  if (ISO_DATE.test(text)) return formatDate(text);
  return text === "" ? null : text;
}

function sortKey(v: string): [number, number | string] {
  let m = DISPLAY_DATE.exec(v);
  if (m && MONTHS.includes(m[2]))
    return [0, Number(m[3]) * 10000 + (MONTHS.indexOf(m[2]) + 1) * 100 + Number(m[1])];
  m = DISPLAY_PERIOD.exec(v);
  if (m && MONTHS.includes(m[1])) return [1, Number(m[2]) * 100 + MONTHS.indexOf(m[1]) + 1];
  if (DISPLAY_NUMBER.test(v)) return [2, Number(v.replace(/[,%]/g, ""))];
  return [3, v];
}

function compareDisplay(a: string | null, b: string | null): number {
  if (a == null || b == null) return a == null ? (b == null ? 0 : -1) : 1;
  const [ca, ka] = sortKey(a);
  const [cb, kb] = sortKey(b);
  if (ca !== cb) return ca - cb;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

export function withDisplayValueFilters(columnDefs: ColDef[]): ColDef[] {
  return columnDefs.map((col) => {
    if (
      col.filter === false ||
      (col.filter !== undefined && col.filter !== true && col.filter !== "agSetColumnFilter")
    ) {
      return col;
    }
    return {
      ...col,
      filterValueGetter: col.filterValueGetter ?? displayText,
      filterParams: {
        treeList: false,
        valueFormatter: (p: { value: string | null }) => p.value,
        comparator: compareDisplay,
        ...(col.filterParams ?? {}),
      },
    };
  });
}
