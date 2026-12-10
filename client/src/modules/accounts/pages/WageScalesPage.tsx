import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAppDialog } from "@/hooks/use-app-dialog";
import { usePermissions } from "@/contexts/PermissionsContext";
import {
  useVesselTypesV2,
  useAdditionalGroupsV2,
} from "@/hooks/v2/useMasterDataV2";
import { useVesselLookup } from "@/hooks/useVesselLookup";
import AgGridTable from "./AccountsGridTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Pencil, Copy, Trash2 } from "lucide-react";
import { accountsApiV2, parseApiError, ACCOUNTS_BASE } from "../api/accountsApiV2";
import { formatDate } from "../accountsFormat";
import { CURRENCIES } from "../accountsConstants";
import WageScaleEditor from "./WageScaleEditor";
import WageScaleDateInput from "./WageScaleDateInput";
import {
  getRevisionDateError,
  getWageScaleDateError,
  revisionMinimum,
} from "@shared/v2/accounts/wageScaleRevisionDates";

const LIST_KEY = [`${ACCOUNTS_BASE}/wage-scales`];

type ScopeKind = "fleet" | "group" | "vessel";

interface ScaleForm {
  scaleName: string;
  description: string;
  currency: string;
  scopeKind: ScopeKind;
  vesselUuid: string;
  vesselGroupUuid: string;
  effectiveFrom: string;
  effectiveTo: string;
}

const emptyForm: ScaleForm = {
  scaleName: "",
  description: "",
  currency: "USD",
  scopeKind: "fleet",
  vesselUuid: "",
  vesselGroupUuid: "",
  effectiveFrom: "",
  effectiveTo: "",
};

function StatusCell({ value }: { value: string }) {
  const map: Record<string, string> = {
    draft: "bg-slate-200 text-slate-700",
    active: "bg-green-100 text-green-700",
    superseded: "bg-amber-100 text-amber-700",
  };
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-medium ${map[value] ?? "bg-slate-200"}`}
    >
      {value}
    </span>
  );
}

export default function WageScalesPage() {
  const { toast } = useToast();
  const { ask, dialog } = useAppDialog();
  const { canCreate, canEdit, canDelete } = usePermissions();
  const mayCreate = canCreate("Account Wage Scales");
  const mayEdit = canEdit("Account Wage Scales");
  const mayDelete = canDelete("Account Wage Scales");

  const [openUuid, setOpenUuid] = useState<string | null>(null);

  const { data: rows = [], isLoading } = useQuery<any[]>({ queryKey: LIST_KEY });
  const { data: vesselTypes = [] } = useVesselTypesV2();
  const { data: vesselGroups = [] } = useAdditionalGroupsV2();
  const { vessels, getVesselName } = useVesselLookup();

  const vtName = useMemo(() => {
    const m = new Map<string, string>();
    vesselTypes.forEach((v: any) =>
      m.set(v.vtUuid ?? v.uuid, v.vesselType ?? v.name),
    );
    return m;
  }, [vesselTypes]);
  const vgName = useMemo(() => {
    const m = new Map<string, string>();
    vesselGroups.forEach((v: any) =>
      m.set(v.agUuid ?? v.uuid, v.name),
    );
    return m;
  }, [vesselGroups]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<ScaleForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [dateFormVersion, setDateFormVersion] = useState(0);
  const dateValidity = useRef({ effectiveFrom: true, effectiveTo: true });

  const set = <K extends keyof ScaleForm>(key: K, value: ScaleForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const openCreate = () => {
    dateValidity.current = { effectiveFrom: true, effectiveTo: true };
    setDateFormVersion((version) => version + 1);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const handleCreate = async () => {
    if (!form.scaleName.trim()) {
      toast({
        title: "Missing field",
        description: "Scale name is required.",
        variant: "destructive",
      });
      return;
    }
    const dateError = getWageScaleDateError(form.effectiveFrom, form.effectiveTo);
    if (dateError || !dateValidity.current.effectiveFrom || !dateValidity.current.effectiveTo) {
      toast({
        title: "Invalid effective months",
        description: dateError || "Correct or clear the invalid month.",
        variant: "destructive",
      });
      return;
    }
    if (form.scopeKind === "group" && !form.vesselGroupUuid) {
      toast({
        title: "Missing field",
        description: "Select a vessel group.",
        variant: "destructive",
      });
      return;
    }
    if (form.scopeKind === "vessel" && !form.vesselUuid) {
      toast({
        title: "Missing field",
        description: "Select a vessel.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      const created = await accountsApiV2.wageScales.create({
        scaleName: form.scaleName.trim(),
        description: form.description.trim() || null,
        currency: form.currency,
        vesselUuid: form.scopeKind === "vessel" ? form.vesselUuid : null,
        vesselGroupUuid:
          form.scopeKind === "group" ? form.vesselGroupUuid : null,
        effectiveFrom: form.effectiveFrom || null,
        effectiveTo: form.effectiveTo || null,
      });
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      setDialogOpen(false);
      toast({ title: "Wage scale created" });
      const uuid = created?.scaleUuid ?? created?.scale?.scaleUuid;
      if (uuid) setOpenUuid(uuid);
    } catch (err) {
      toast({
        title: "Create failed",
        description: parseApiError(err).message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const [supersedeRow, setSupersedeRow] = useState<any | null>(null);
  const [supersedeFrom, setSupersedeFrom] = useState("");
  const [superseding, setSuperseding] = useState(false);
  const [revisionFormVersion, setRevisionFormVersion] = useState(0);
  const revisionDateValid = useRef(true);

  const supersedeMin = supersedeRow
    ? revisionMinimum(supersedeRow)
    : undefined;
  const handleSupersede = (row: any) => {
    try {
      const minimum = revisionMinimum(row);
      revisionDateValid.current = true;
      setRevisionFormVersion((version) => version + 1);
      setSupersedeRow(row);
      setSupersedeFrom(minimum);
    } catch (error) {
      toast({
        title: "Cannot create revision",
        description: error instanceof Error ? error.message : "Invalid predecessor date.",
        variant: "destructive",
      });
    }
  };

  const confirmSupersede = async () => {
    const row = supersedeRow;
    if (!row) return;
    if (!supersedeFrom) {
      toast({
        title: "Effective From required",
        description:
          "The revision needs an Effective From date — without it, wage calculation can never switch to it.",
        variant: "destructive",
      });
      return;
    }
    const dateError = getRevisionDateError(row, supersedeFrom);
    if (dateError) {
      toast({
        title: "Invalid revision date",
        description: dateError,
        variant: "destructive",
      });
      return;
    }
    if (!revisionDateValid.current) {
      toast({
        title: "Invalid revision date",
        description: "Enter a valid Effective From date for the revision.",
        variant: "destructive",
      });
      return;
    }
    setSuperseding(true);
    try {
      const created = await accountsApiV2.wageScales.supersede(
        row.scaleUuid,
        undefined,
        supersedeFrom,
      );
      setSupersedeRow(null);
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      toast({ title: "New draft version created" });
      const uuid = created?.scaleUuid ?? created?.scale?.scaleUuid;
      if (uuid) setOpenUuid(uuid);
    } catch (err) {
      toast({
        title: "Supersede failed",
        description: parseApiError(err).message,
        variant: "destructive",
      });
    } finally {
      setSuperseding(false);
    }
  };

  const handleDelete = async (row: any) => {
    const confirmed = await ask(`Delete draft "${row.scaleName}"?`, {
      title: "Delete wage scale draft",
      actionLabel: "Delete draft",
      cancelLabel: "Keep draft",
    });
    if (!confirmed) return;
    try {
      await accountsApiV2.wageScales.remove(row.scaleUuid);
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      toast({ title: "Wage scale deleted" });
    } catch (err) {
      toast({
        title: "Delete failed",
        description: parseApiError(err).message,
        variant: "destructive",
      });
    }
  };

  const scopeLabel = (row: any) => {
    if (!row.vesselTypeUuid && !row.vesselUuid && !row.vesselGroupUuid)
      return "Fleet-wide";
    const parts: string[] = [];
    if (row.vesselTypeUuid)
      parts.push(`Legacy type: ${vtName.get(row.vesselTypeUuid) ?? row.vesselTypeUuid}`);
    if (row.vesselUuid)
      parts.push(`Vessel: ${getVesselName(row.vesselUuid) ?? row.vesselUuid}`);
    if (row.vesselGroupUuid)
      parts.push(`Group: ${vgName.get(row.vesselGroupUuid) ?? row.vesselGroupUuid}`);
    return parts.join(" · ");
  };

  const columnDefs = useMemo<ColDef[]>(
    () => [
      { headerName: "Scale name", field: "scaleName", minWidth: 200, flex: 1 },
      {
        headerName: "Scope",
        colId: "scope",
        width: 160,
        valueGetter: (p) => scopeLabel(p.data),
      },
      { headerName: "Currency", field: "currency", width: 100 },
      {
        headerName: "Status",
        field: "status",
        width: 120,
        cellRenderer: (p: any) => <StatusCell value={p.value} />,
      },
      {
        headerName: "Effective from",
        field: "effectiveFrom",
        width: 130,
        valueFormatter: (p) => formatDate(p.value),
      },
      {
        headerName: "Effective to",
        field: "effectiveTo",
        width: 130,
        valueFormatter: (p) => formatDate(p.value),
      },
      {
        headerName: "Actions",
        width: 140,
        pinned: "right",
        sortable: false,
        filter: false,
        cellRenderer: (p: any) => {
          const row = p.data;
          return (
            <div className="flex gap-2 items-center h-full">
              <button
                className="text-[#16569e] hover:text-[#12467f]"
                onClick={() => setOpenUuid(row.scaleUuid)}
                data-testid={`button-open-scale-${row.scaleUuid}`}
                title={row.status === "draft" ? "Edit" : "View"}
              >
                <Pencil size={15} />
              </button>
              {mayEdit && row.status === "active" && (
                <button
                  className="text-amber-600 hover:text-amber-800"
                  onClick={() => handleSupersede(row)}
                  data-testid={`button-supersede-scale-${row.scaleUuid}`}
                  title="Supersede"
                >
                  <Copy size={15} />
                </button>
              )}
              {mayDelete && row.status === "draft" && (
                <button
                  type="button"
                  className="text-red-500 hover:text-red-700"
                  onClick={() => handleDelete(row)}
                  data-testid={`button-delete-scale-${row.scaleUuid}`}
                  title="Delete"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mayEdit, mayDelete, vtName, vgName],
  );

  if (openUuid) {
    return (
      <>
        <WageScaleEditor scaleUuid={openUuid} onBack={() => setOpenUuid(null)} />
        {dialog}
      </>
    );
  }

  return (
    <div className="p-4 flex flex-col h-full" data-testid="page-wage-scales">
      {dialog}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-black">Wage Scales</h1>
          <p className="text-sm text-muted-foreground">
            Effective-dated rate matrices by rank, nationality and seniority.
          </p>
        </div>
        {mayCreate && (
          <Button
            onClick={openCreate}
            className="bg-[#16569e] hover:bg-[#12467f]"
            data-testid="button-new-scale"
          >
            <Plus size={15} className="mr-1" />
            New wage scale
          </Button>
        )}
      </div>

      <div className="flex-1 min-h-[400px]">
        <AgGridTable
          rowData={rows}
          columnDefs={columnDefs}
          loading={isLoading}
          height="100%"
          enableSideBar={false}
        />
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New wage scale</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Scale name</Label>
              <Input
                value={form.scaleName}
                onChange={(e) => set("scaleName", e.target.value)}
                data-testid="input-scale-name"
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Description</Label>
              <Textarea
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                rows={2}
                data-testid="input-scale-description"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Currency</Label>
              <Select
                value={form.currency}
                onValueChange={(v) => set("currency", v)}
              >
                <SelectTrigger className="h-9" data-testid="select-scale-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Applies to</Label>
              <Select
                value={form.scopeKind}
                onValueChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    scopeKind: v as ScopeKind,
                    vesselUuid: "",
                    vesselGroupUuid: "",
                  }))
                }
              >
                <SelectTrigger className="h-9" data-testid="select-scale-scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fleet">Any (fleet-wide)</SelectItem>
                  <SelectItem value="group">Vessel group</SelectItem>
                  <SelectItem value="vessel">Vessel</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.scopeKind === "group" && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>Vessel group</Label>
                <Select
                  value={form.vesselGroupUuid}
                  onValueChange={(v) => set("vesselGroupUuid", v)}
                >
                  <SelectTrigger className="h-9" data-testid="select-scale-vessel-group">
                    <SelectValue placeholder="Select a vessel group" />
                  </SelectTrigger>
                  <SelectContent>
                    {vesselGroups.map((v: any) => {
                      const id = v.agUuid ?? v.uuid;
                      return (
                        <SelectItem key={id} value={id}>
                          {v.name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.scopeKind === "vessel" && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>Vessel</Label>
                <Select
                  value={form.vesselUuid}
                  onValueChange={(v) => set("vesselUuid", v)}
                >
                  <SelectTrigger className="h-9" data-testid="select-scale-vessel">
                    <SelectValue placeholder="Select a vessel" />
                  </SelectTrigger>
                  <SelectContent>
                    {vessels.map((v) => (
                      <SelectItem key={v.entryId} value={v.entryId}>
                        {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <p
              className="text-xs text-muted-foreground sm:col-span-2"
              data-testid="text-scale-scope-help"
            >
              A vessel-specific scale is used first, then a vessel group scale,
              then a fleet-wide scale.
            </p>
            <div className="flex flex-col gap-1.5">
              <Label>Effective from</Label>
              <WageScaleDateInput
                resetKey={`from-${dateFormVersion}`}
                height={36}
                edge="start"
                value={form.effectiveFrom}
                onChange={(e) => set("effectiveFrom", e.target.value)}
                onDraftValidityChange={(valid) => {
                  dateValidity.current.effectiveFrom = valid;
                }}
                data-testid="input-scale-effective-from"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Effective to</Label>
              <WageScaleDateInput
                resetKey={`to-${dateFormVersion}`}
                height={36}
                edge="end"
                value={form.effectiveTo}
                onChange={(e) => set("effectiveTo", e.target.value)}
                min={form.effectiveFrom || undefined}
                onDraftValidityChange={(valid) => {
                  dateValidity.current.effectiveTo = valid;
                }}
                data-testid="input-scale-effective-to"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              data-testid="button-cancel-scale"
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={saving}
              className="bg-[#16569e] hover:bg-[#12467f]"
              data-testid="button-create-scale"
            >
              {saving ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!supersedeRow}
        onOpenChange={(o) => !o && setSupersedeRow(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Supersede "{supersedeRow?.scaleName}"</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This creates a new draft revision you can edit. Wage calculation
            switches to the revision from its Effective From date onward.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label>Revision effective from</Label>
            <WageScaleDateInput
              key={revisionFormVersion}
              savedValue=""
              resetKey={String(revisionFormVersion)}
              height={36}
              min={supersedeMin}
              edge="start"
              value={supersedeFrom}
              onChange={(e) => setSupersedeFrom(e.target.value)}
              onDraftValidityChange={(valid) => { revisionDateValid.current = valid; }}
              data-testid="input-supersede-effective-from"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setSupersedeRow(null)}
              data-testid="button-cancel-supersede"
            >
              Cancel
            </Button>
            <Button
              onClick={confirmSupersede}
              disabled={superseding || !supersedeFrom}
              className="bg-[#16569e] hover:bg-[#12467f]"
              data-testid="button-confirm-supersede"
            >
              {superseding ? "Creating…" : "Create revision"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
