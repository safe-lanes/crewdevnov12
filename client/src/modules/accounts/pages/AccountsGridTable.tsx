import { useCallback, useMemo, useState } from "react";
import type { ColDef, GridApi, GridReadyEvent } from "ag-grid-community";
import AgGridTable, {
  type AgGridTableProps,
} from "@/components/AgGrid/AgGridTable";
import AgGridTableActions from "@/components/AgGrid/AgGridTableActions";
import { withDisplayValueFilters } from "../accountsGridFilters";

/**
 * Right-aligned (amount) columns keep right-aligned cells but use the standard
 * header layout: name on the left, filter and menu icons on the right.
 */
function withStandardHeaderLayout(col: ColDef): ColDef {
  const types = Array.isArray(col.type) ? col.type : String(col.type ?? "").split(",");
  const rightAligned = types.some(
    (t) => t.trim() === "rightAligned" || t.trim() === "numericColumn",
  );
  return rightAligned && col.headerClass === undefined ? { ...col, headerClass: [] } : col;
}

export default function AccountsGridTable({
  onGridReady,
  columnDefs,
  ...props
}: AgGridTableProps) {
  const [gridApi, setGridApi] = useState<GridApi | null>(null);
  const filterColumnDefs = useMemo(
    () => withDisplayValueFilters(columnDefs).map(withStandardHeaderLayout),
    [columnDefs],
  );

  const handleGridReady = useCallback(
    (event: GridReadyEvent) => {
      setGridApi(event.api);
      onGridReady?.(event);
    },
    [onGridReady],
  );

  return (
    <>
      <AgGridTable
        {...props}
        columnDefs={filterColumnDefs}
        onGridReady={handleGridReady}
      />
      {gridApi && (
        <div
          className="bg-white border-t border-gray-200 px-4 py-3 flex justify-end items-center print:hidden"
          style={{ marginTop: "-1px" }}
        >
          <AgGridTableActions
            gridApi={gridApi}
            showExportButtons={false}
            showFilterButtons={true}
            showGroupButtons={false}
            showSelectionButtons={false}
          />
        </div>
      )}
    </>
  );
}
