import { useMemo, useRef, useState, type ComponentPropsWithoutRef, type FocusEventHandler } from "react";
import { accountsStatusBadgeClass } from "../accountsStatusBadgeStyles";
import { useQuery } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAppDialog } from "@/hooks/use-app-dialog";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useNationalitiesV2 } from "@/hooks/v2/useMasterDataV2";
import AgGridTable from "./AccountsGridTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FormattedDateInput,
  formatIsoDate,
} from "@/components/ui/formatted-date-input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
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
import { Plus, Pencil, Trash2, Download } from "lucide-react";
import { accountsApiV2, parseApiError, ACCOUNTS_BASE } from "../api/accountsApiV2";
import { formatDate } from "../accountsFormat";
import {
  getEffectivePeriodReason,
  selectionChanged,
} from "@shared/v2/accounts/payElementEffectivePeriod";
import {
  PAY_ELEMENT_TYPES,
  PAY_ELEMENT_CATEGORIES,
  CALC_METHODS,
  PAYMENT_TIMINGS,
  ROUNDING_RULES,
  PAY_ELEMENT_STATUSES,
  labelOf,
  type Option,
} from "../accountsConstants";

const LIST_KEY = [`${ACCOUNTS_BASE}/pay-elements`];

interface ElementForm {
  code: string;
  name: string;
  description: string;
  type: string;
  category: string;
  calcMethod: string;
  percentageBaseElementUuid: string;
  prorate: boolean;
  roundingRule: string;
  nationalityConditional: boolean;
  applicableNationalityUuids: string[];
  showsOnPayslip: boolean;
  showsOnPortage: boolean;
  paymentTiming: string;
  status: string;
  effectiveFrom: string;
  effectiveTo: string;
  glCode: string;
}

const emptyForm: ElementForm = {
  code: "",
  name: "",
  description: "",
  type: "",
  category: "",
  calcMethod: "",
  percentageBaseElementUuid: "",
  prorate: false,
  roundingRule: "",
  nationalityConditional: false,
  applicableNationalityUuids: [],
  showsOnPayslip: true,
  showsOnPortage: true,
  paymentTiming: "",
  status: "",
  effectiveFrom: "",
  effectiveTo: "",
  glCode: "",
};

function natLabel(n: any): string {
  return n?.nationality || n?.countryName || n?.natUuid || "";
}

type PayElementDateInputProps = Pick<
  Extract<ComponentPropsWithoutRef<typeof FormattedDateInput>, { mode?: "date" }>,
  "value" | "onChange" | "onDraftValidityChange" | "min" | "data-testid"
>;

function PayElementDateInput({ onDraftValidityChange, ...props }: PayElementDateInputProps) {
  // Keep an unsupported saved value on its original input for this dialog session.
  const [useNativeInput] = useState(() => Boolean(props.value && !formatIsoDate(props.value)));
  const draft = useRef(formatIsoDate(props.value));
  const handleBlurCapture: FocusEventHandler<HTMLDivElement> = (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "date") return;
    if (input.matches(":disabled") || !input.validity.valid) return;
    if (input.value === props.value) return;
    if (input.value !== "" && !formatIsoDate(input.value)) return;
    // Accept a pending calendar selection before the shared blur handler resets it.
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  if (useNativeInput) return <Input {...props} type="date" />;

  return (
    <div style={{ minHeight: 56 }} onBlurCapture={handleBlurCapture}>
      <FormattedDateInput
        {...props}
        key={props.min || ""}
        initialDraft={draft.current}
        onDraftChange={(value) => { draft.current = value; }}
        mode="date"
        className="min-w-0 border-input text-base md:text-sm"
        acceptCalendarInputEvents
        retainInvalidDraftOnBlur
        onDraftValidityChange={onDraftValidityChange}
      />
    </div>
  );
}

export default function PayElementsPage() {
  const { toast } = useToast();
  const { ask, dialog } = useAppDialog();
  const { canCreate, canEdit, canDelete } = usePermissions();
  const mayCreate = canCreate("Account Pay Elements");
  const mayEdit = canEdit("Account Pay Elements");
  const mayDelete = canDelete("Account Pay Elements");

  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: allElements = [], isLoading } = useQuery<any[]>({
    queryKey: LIST_KEY,
  });
  const { data: nationalities = [] } = useNationalitiesV2();

  const rows = useMemo(
    () =>
      allElements.filter((e) => {
        if (typeFilter !== "all" && e.type !== typeFilter) return false;
        if (categoryFilter !== "all" && e.category !== categoryFilter)
          return false;
        if (statusFilter !== "all" && e.status !== statusFilter) return false;
        return true;
      }),
    [allElements, typeFilter, categoryFilter, statusFilter],
  );

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUuid, setEditingUuid] = useState<string | null>(null);
  const [form, setForm] = useState<ElementForm>(emptyForm);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dateFormVersion, setDateFormVersion] = useState(0);
  const dateValidity = useRef({ effectiveFrom: true, effectiveTo: true });

  const resetDateInputs = () => {
    dateValidity.current = { effectiveFrom: true, effectiveTo: true };
    setDateFormVersion((version) => version + 1);
  };

  const set = <K extends keyof ElementForm>(key: K, value: ElementForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const openCreate = () => {
    setValidationAttempted(false);
    resetDateInputs();
    setEditingUuid(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEdit = (row: any) => {
    setValidationAttempted(false);
    resetDateInputs();
    setEditingUuid(row.payElementUuid);
    setForm({
      code: row.code ?? "",
      name: row.name ?? "",
      description: row.description ?? "",
      type: row.type ?? "earning",
      category: row.category ?? "basic",
      calcMethod: row.calcMethod ?? "fixed_amount",
      percentageBaseElementUuid: row.percentageBaseElementUuid ?? "",
      prorate: row.prorate ?? false,
      roundingRule: row.roundingRule ?? "nearest",
      nationalityConditional: row.nationalityConditional ?? false,
      applicableNationalityUuids: row.applicableNationalityUuids ?? [],
      showsOnPayslip: row.showsOnPayslip ?? true,
      showsOnPortage: row.showsOnPortage ?? true,
      paymentTiming: row.paymentTiming ?? "paid_on_board",
      status: row.status ?? "active",
      effectiveFrom: row.effectiveFrom ?? "",
      effectiveTo: row.effectiveTo ?? "",
      glCode: row.glCode ?? "",
    });
    setDialogOpen(true);
  };

  const buildPayload = () => {
    const payload: Record<string, unknown> = {
      code: form.code.trim(),
      name: form.name.trim(),
      description: form.description.trim() || null,
      type: form.type,
      category: form.category,
      calcMethod: form.calcMethod,
      prorate: form.prorate,
      roundingRule: form.roundingRule,
      nationalityConditional: form.nationalityConditional,
      showsOnPayslip: form.showsOnPayslip,
      showsOnPortage: form.showsOnPortage,
      paymentTiming: form.paymentTiming,
      status: form.status,
      effectiveFrom: form.effectiveFrom || null,
      effectiveTo: form.effectiveTo || null,
      glCode: form.glCode.trim() || null,
      percentageBaseElementUuid:
        form.calcMethod === "percentage_of_base"
          ? form.percentageBaseElementUuid || null
          : null,
      applicableNationalityUuids: form.nationalityConditional
        ? form.applicableNationalityUuids
        : null,
    };
    return payload;
  };

  const requiredErrors: Record<string, string> = {};
  if (!form.code.trim()) {
    requiredErrors.code = "Code is required.";
  }
  if (!form.name.trim()) {
    requiredErrors.name = "Name is required.";
  }
  for (const [key, label] of [
    ["type", "Type"],
    ["category", "Category"],
    ["calcMethod", "Calculation Method"],
    ["paymentTiming", "Payment Timing"],
    ["roundingRule", "Rounding Rule"],
    ["status", "Status"],
  ] as const) {
    if (!form[key]) {
      requiredErrors[key] = `${label} is required.`;
    }
  }
  if (
    form.calcMethod === "percentage_of_base" &&
    !form.percentageBaseElementUuid
  ) {
    requiredErrors.percentageBaseElementUuid =
      "Percentage base element is required.";
  }
  if (
    form.nationalityConditional &&
    form.applicableNationalityUuids.length === 0
  ) {
    requiredErrors.applicableNationalityUuids =
      "Select at least one applicable nationality.";
  }
  const originalElement = editingUuid
    ? allElements.find((element) => element.payElementUuid === editingUuid)
    : undefined;

  const previousBaseSelection =
    originalElement?.calcMethod === "percentage_of_base"
      ? {
          payElementUuid: originalElement.percentageBaseElementUuid,
          effectiveFrom: originalElement.effectiveFrom,
          effectiveTo: originalElement.effectiveTo,
        }
      : undefined;

  const nextBaseSelection = {
    payElementUuid: form.percentageBaseElementUuid,
    effectiveFrom: form.effectiveFrom,
    effectiveTo: form.effectiveTo,
  };

  if (
    form.calcMethod === "percentage_of_base" &&
    selectionChanged(previousBaseSelection, nextBaseSelection)
  ) {
    const reason = getEffectivePeriodReason(
      allElements.find(
        (element) =>
          element.payElementUuid === form.percentageBaseElementUuid,
      ),
      form,
    );

    if (reason) requiredErrors.percentageBaseElementUuid = reason;
  }
  const errors: Record<string, string> =
    validationAttempted ? requiredErrors : {};

  const handleSave = async () => {
    setValidationAttempted(true);
    if (Object.keys(requiredErrors).length > 0) {
      toast({
        title: "Validation Error",
        description: "Please fix the highlighted errors before saving.",
        variant: "destructive",
      });
      return;
    }
    if (
      form.effectiveFrom &&
      form.effectiveTo &&
      form.effectiveTo < form.effectiveFrom
    ) {
      toast({
        title: "Invalid effective dates",
        description: "Effective to must be on or after effective from.",
        variant: "destructive",
      });
      return;
    }
    if (!dateValidity.current.effectiveFrom || !dateValidity.current.effectiveTo) {
      toast({
        title: "Invalid date",
        description: "Correct or clear Effective from and Effective to before saving.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    try {
      if (editingUuid) {
        await accountsApiV2.payElements.update(editingUuid, buildPayload());
      } else {
        await accountsApiV2.payElements.create(buildPayload());
      }
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      toast({ title: editingUuid ? "Element updated" : "Element created" });
      setDialogOpen(false);
    } catch (err) {
      toast({
        title: "Save failed",
        description: parseApiError(err).message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: any) => {
    const confirmed = await ask(
      `Delete pay element "${row.name}"? This performs a soft-delete.`,
      {
        title: "Delete pay element",
        actionLabel: "Delete pay element",
        cancelLabel: "Keep pay element",
      },
    );
    if (!confirmed) return;
    try {
      await accountsApiV2.payElements.remove(row.payElementUuid);
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      toast({ title: "Element deleted" });
    } catch (err) {
      const info = parseApiError(err);
      toast({
        title: "Cannot delete element",
        description: info.message,
        variant: "destructive",
      });
    }
  };

  const handleSeed = async () => {
    setSaving(true);
    try {
      await accountsApiV2.payElements.seedStandard();
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      toast({ title: "Standard maritime elements loaded" });
    } catch (err) {
      toast({
        title: "Seed failed",
        description: parseApiError(err).message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const columnDefs = useMemo<ColDef[]>(
    () => [
      { headerName: "Code", field: "code", width: 110, pinned: "left" },
      { headerName: "Name", field: "name", minWidth: 180, flex: 1 },
      {
        headerName: "Type",
        field: "type",
        width: 150,
        valueFormatter: (p) => labelOf(PAY_ELEMENT_TYPES, p.value),
      },
      {
        headerName: "Category",
        field: "category",
        width: 150,
        valueFormatter: (p) => labelOf(PAY_ELEMENT_CATEGORIES, p.value),
      },
      {
        headerName: "Calc method",
        field: "calcMethod",
        width: 150,
        valueFormatter: (p) => labelOf(CALC_METHODS, p.value),
      },
      {
        headerName: "Payment timing",
        field: "paymentTiming",
        width: 160,
        valueFormatter: (p) => labelOf(PAYMENT_TIMINGS, p.value),
      },
      {
        headerName: "Prorate",
        field: "prorate",
        width: 100,
        valueFormatter: (p) => (p.value ? "Yes" : "No"),
      },
      {
        headerName: "Nat. conditional",
        field: "nationalityConditional",
        width: 130,
        valueFormatter: (p) => (p.value ? "Yes" : "No"),
      },
      {
        headerName: "Status",
        field: "status",
        width: 110,
        filterValueGetter: (p) => labelOf(PAY_ELEMENT_STATUSES, p.data?.status),
        cellClass: "accounts-status-badge-cell",
        cellRenderer: (p: any) => (
          <Badge
            variant={p.value === "active" ? "default" : "secondary"}
            className={
              p.value === "active"
                ? accountsStatusBadgeClass("green")
                : p.value === "inactive"
                  ? accountsStatusBadgeClass("grey")
                  : undefined
            }
            data-testid={`status-element-${p.data?.code}`}
          >
            {labelOf(PAY_ELEMENT_STATUSES, p.value)}
          </Badge>
        ),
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
        width: 110,
        pinned: "right",
        sortable: false,
        filter: false,
        cellRenderer: (p: any) => (
          <div className="flex gap-1 items-center h-full">
            {mayEdit && (
              <button
                className="text-[#16569e] hover:text-[#12467f]"
                onClick={() => openEdit(p.data)}
                data-testid={`button-edit-element-${p.data?.code}`}
                title="Edit"
              >
                <Pencil size={15} />
              </button>
            )}
            {mayDelete && (
              <button
                type="button"
                className="text-red-500 hover:text-red-700"
                onClick={() => handleDelete(p.data)}
                data-testid={`button-delete-element-${p.data?.code}`}
                title="Delete"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mayEdit, mayDelete],
  );

  const baseCandidates = allElements.filter(
    (e) => e.payElementUuid !== editingUuid,
  );

  return (
    <div className="p-4 flex flex-col h-full" data-testid="page-pay-elements">
      {dialog}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-black">
            Pay Elements Library
          </h1>
          <p className="text-sm text-muted-foreground">
            The master list of earnings, deductions and contributions used
            across wage scales and contracts.
          </p>
        </div>
        <div className="flex gap-2">
          {mayCreate && allElements.length === 0 && (
            <Button
              variant="outline"
              onClick={handleSeed}
              disabled={saving}
              data-testid="button-seed-standard"
            >
              <Download size={15} className="mr-1" />
              Load standard maritime elements
            </Button>
          )}
          {mayCreate && (
            <Button
              onClick={openCreate}
              className="bg-[#16569e] hover:bg-[#12467f]"
              data-testid="button-new-element"
            >
              <Plus size={15} className="mr-1" />
              New element
            </Button>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <FilterSelect
          label="Type"
          value={typeFilter}
          onChange={setTypeFilter}
          options={PAY_ELEMENT_TYPES}
          allLabel="All types"
          testId="filter-type"
        />
        <FilterSelect
          label="Category"
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={PAY_ELEMENT_CATEGORIES}
          allLabel="All categories"
          testId="filter-category"
        />
        <FilterSelect
          label="Status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={PAY_ELEMENT_STATUSES}
          allLabel="All statuses"
          testId="filter-status"
        />
        <Button
          type="button"
          variant="outline"
          className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] px-3 shrink-0"
          onClick={() => {
            setTypeFilter("all");
            setCategoryFilter("all");
            setStatusFilter("all");
          }}
          data-testid="button-clear-filters"
        >
          Clear
        </Button>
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
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingUuid ? "Edit pay element" : "New pay element"}
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <div className="flex flex-col gap-1.5">
              <Label>Code <span className="text-red-500">*</span></Label>
              <Input
                value={form.code}
                onChange={(e) => set("code", e.target.value)}
                disabled={!!editingUuid}
                className={errors.code ? "border-red-500" : undefined}
                aria-invalid={!!errors.code}
                data-testid="input-element-code"
              />
              {errors.code && (
                <p className="text-xs text-red-500" role="alert">{errors.code}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Name <span className="text-red-500">*</span></Label>
              <Input
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                className={errors.name ? "border-red-500" : undefined}
                aria-invalid={!!errors.name}
                data-testid="input-element-name"
              />
              {errors.name && (
                <p className="text-xs text-red-500" role="alert">{errors.name}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Description</Label>
              <Textarea
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                rows={2}
                data-testid="input-element-description"
              />
            </div>

            <DialogSelect
              label="Type"
              placeholder="Select Type"
              value={form.type}
              options={PAY_ELEMENT_TYPES}
              onChange={(v) => set("type", v)}
              testId="select-element-type"
              error={errors.type}
            />
            <DialogSelect
              label="Category"
              placeholder="Select Category"
              value={form.category}
              options={PAY_ELEMENT_CATEGORIES}
              onChange={(v) => set("category", v)}
              testId="select-element-category"
              error={errors.category}
            />
            <div className="flex flex-col gap-1.5">
              <Label>GL code (accounting)</Label>
              <Input
                value={form.glCode}
                onChange={(e) => set("glCode", e.target.value)}
                placeholder="e.g. 5100-WAGES (optional)"
                data-testid="input-element-gl-code"
              />
            </div>
            <DialogSelect
              label="Calc method"
              placeholder="Select Calculation Method"
              value={form.calcMethod}
              options={CALC_METHODS}
              onChange={(v) => set("calcMethod", v)}
              testId="select-element-calc-method"
              error={errors.calcMethod}
            />
            <DialogSelect
              label="Payment timing"
              placeholder="Select Payment Timing"
              value={form.paymentTiming}
              options={PAYMENT_TIMINGS}
              onChange={(v) => set("paymentTiming", v)}
              testId="select-element-payment-timing"
              error={errors.paymentTiming}
            />

            {form.calcMethod === "percentage_of_base" && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>Percentage base element <span className="text-red-500">*</span></Label>
                <Select
                  value={form.percentageBaseElementUuid}
                  onValueChange={(v) => set("percentageBaseElementUuid", v)}
                >
                  <SelectTrigger
                    className={`h-9${errors.percentageBaseElementUuid ? " border-red-500" : ""}`}
                    aria-invalid={!!errors.percentageBaseElementUuid}
                    data-testid="select-percentage-base"
                  >
                    <SelectValue placeholder="Select base element" />
                  </SelectTrigger>
                  <SelectContent>
                    {baseCandidates.map((e) => (
                      <SelectItem
                        key={e.payElementUuid}
                        value={e.payElementUuid}
                        disabled={
                          e.status === "inactive" ||
                          !!getEffectivePeriodReason(e, form)
                        }
                      >
                        {e.code} — {e.name}
                        {getEffectivePeriodReason(e, form)
                          ? " (Not effective for the selected period)"
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.percentageBaseElementUuid && (
                  <p className="text-xs text-red-500" role="alert">{errors.percentageBaseElementUuid}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Required: the element this percentage is calculated from.
                </p>
              </div>
            )}

            <DialogSelect
              label="Rounding rule"
              placeholder="Select Rounding Rule"
              value={form.roundingRule}
              options={ROUNDING_RULES}
              onChange={(v) => set("roundingRule", v)}
              testId="select-element-rounding"
              error={errors.roundingRule}
            />
            <DialogSelect
              label="Status"
              placeholder="Select Status"
              value={form.status}
              options={PAY_ELEMENT_STATUSES}
              onChange={(v) => set("status", v)}
              testId="select-element-status"
              error={errors.status}
            />

            <div className="flex flex-col gap-1.5">
              <Label>Effective from</Label>
              <PayElementDateInput
                key={dateFormVersion}
                value={form.effectiveFrom}
                onChange={(e) => set("effectiveFrom", e.target.value)}
                onDraftValidityChange={(valid) => {
                  dateValidity.current.effectiveFrom = valid;
                }}
                data-testid="input-element-effective-from"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Effective to</Label>
              <PayElementDateInput
                key={dateFormVersion}
                value={form.effectiveTo}
                min={form.effectiveFrom || undefined}
                onChange={(e) => set("effectiveTo", e.target.value)}
                onDraftValidityChange={(valid) => {
                  dateValidity.current.effectiveTo = valid;
                }}
                data-testid="input-element-effective-to"
              />
            </div>

            <div className="flex items-center gap-2">
              <Switch
                checked={form.prorate}
                onCheckedChange={(c) => set("prorate", c)}
                data-testid="switch-element-prorate"
              />
              <Label>Prorate for partial months</Label>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Switch
                  checked={form.nationalityConditional}
                  onCheckedChange={(c) => set("nationalityConditional", c)}
                  data-testid="switch-element-nationality-conditional"
                />
                <Label>Nationality conditional</Label>
              </div>
              <p
                className="text-xs text-muted-foreground"
                data-testid="text-nationality-conditional-help"
              >
                Use only for elements that legally apply to certain
                nationalities (e.g. provident funds, SSS). Do NOT use this to
                vary wage amounts by nationality — use nationality variants on
                the wage scale for that.
              </p>
              {form.nationalityConditional &&
                ["basic", "overtime_fixed", "overtime_variable"].includes(
                  form.category,
                ) && (
                  <p
                    className="text-xs text-amber-600"
                    data-testid="text-nationality-conditional-caution"
                  >
                    Core wage elements are rarely nationality-conditional —
                    most crew will earn nothing for this element.
                  </p>
                )}
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={form.showsOnPayslip}
                onCheckedChange={(c) => set("showsOnPayslip", c)}
                data-testid="switch-element-payslip"
              />
              <Label>Show on payslip</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={form.showsOnPortage}
                onCheckedChange={(c) => set("showsOnPortage", c)}
                data-testid="switch-element-portage"
              />
              <Label>Show on portage bill</Label>
            </div>

            {form.nationalityConditional && (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>Applicable nationalities <span className="text-red-500">*</span></Label>
                <div
                  className={`max-h-40 overflow-y-auto rounded border p-2 grid grid-cols-2 gap-1${errors.applicableNationalityUuids ? " border-red-500" : ""}`}
                  role="group"
                  aria-label="Applicable nationalities"
                  aria-invalid={!!errors.applicableNationalityUuids}
                >
                  {nationalities.map((n: any) => {
                    const id = n.natUuid;
                    const checked = form.applicableNationalityUuids.includes(id);
                    return (
                      <label
                        key={id}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            set(
                              "applicableNationalityUuids",
                              e.target.checked
                                ? [...form.applicableNationalityUuids, id]
                                : form.applicableNationalityUuids.filter(
                                    (x) => x !== id,
                                  ),
                            )
                          }
                          data-testid={`checkbox-nationality-${id}`}
                        />
                        {natLabel(n)}
                      </label>
                    );
                  })}
                </div>
                {errors.applicableNationalityUuids && (
                  <p className="text-xs text-red-500" role="alert">{errors.applicableNationalityUuids}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  At least one nationality is required for a
                  nationality-conditional element.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              data-testid="button-cancel-element"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="bg-[#16569e] hover:bg-[#12467f]"
              data-testid="button-save-element"
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
  testId,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  allLabel: string;
  testId: string;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={testId} className="text-xs text-gray-600">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          id={testId}
          className="h-8 w-[180px] text-xs"
          data-testid={testId}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function DialogSelect({
  label,
  placeholder,
  value,
  options,
  onChange,
  testId,
  error,
}: {
  label: string;
  placeholder: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  testId: string;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label} <span className="text-red-500">*</span></Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          className={`h-9 data-[placeholder]:text-muted-foreground${error ? " border-red-500" : ""}`}
          aria-invalid={!!error}
          data-testid={testId}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p className="text-xs text-red-500" role="alert">{error}</p>
      )}
    </div>
  );
}
