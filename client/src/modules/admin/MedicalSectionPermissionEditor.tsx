import { Fragment, useState } from "react";
import { Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  FITNESS_RESOURCE,
  DOCTOR_VISITS_RESOURCE,
  MEDICAL_ACTIONS,
  MEDICAL_PARTS,
} from "@shared/crew-medical-permissions";
import type {
  MedicalAction,
  MedicalDenial,
  MedicalRights,
  MedicalResource,
} from "@shared/crew-medical-permissions";

type Props = {
  source: MedicalRights;
  denies: MedicalDenial[];
  operationalFitnessSource: boolean;
  vesselSummarySource: boolean;
  disabled: boolean;
  vesselClassifiedRole: boolean;
  onChange: (next: MedicalDenial[]) => void;
};

const actionLabels: Record<MedicalAction, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
};

const rowGrid =
  "grid grid-cols-[minmax(0,1fr)_repeat(5,minmax(32px,80px))] items-center border-b border-gray-200 transition-colors hover:bg-blue-50/30";

function MedicalRowInfo({
  resource,
  fitness,
  source,
  operationalFitnessSource,
  vesselSummarySource,
  vesselClassifiedRole,
  disabled,
}: {
  resource: MedicalResource;
  fitness: boolean;
  source: MedicalRights;
  operationalFitnessSource: boolean;
  vesselSummarySource: boolean;
  vesselClassifiedRole: boolean;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const tooltipId = `medical-info-${resource.replace(/\./g, "-")}`;
  const unavailableActions = MEDICAL_ACTIONS.filter(action => {
    const operationalView = fitness && action === "view" && operationalFitnessSource;
    const vesselWriteUnavailable = vesselClassifiedRole && action !== "view";
    return (!source[action] && !operationalView) || vesselWriteUnavailable;
  });
  const unavailableSourceActions = unavailableActions.filter(action => !vesselClassifiedRole || action === "view");

  return (
    <span className="group/medical-info relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={`About ${MEDICAL_PARTS.find(part => part.key === resource)!.label} permissions`}
        aria-describedby={tooltipId}
        aria-expanded={open}
        aria-controls={tooltipId}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => {
          if (event.key === "Escape") setOpen(false);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 outline-none transition-colors hover:bg-sky-100 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600"
      >
        <Info aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`absolute left-0 top-full z-30 mt-1 w-[min(22rem,85vw)] rounded border border-gray-300 bg-white px-3 py-2 text-left text-[11px] font-normal leading-4 text-gray-700 shadow-lg ${
          open ? "block" : "hidden group-hover/medical-info:block group-focus-within/medical-info:block"
        }`}
      >
        <span className="block">
          {fitness
            ? "Fitness covers fitness status, examination dates/expiry and exam/vessel provenance, inheriting CP Medical permissions."
            : resource === DOCTOR_VISITS_RESOURCE
              ? "Doctor visits covers every visit field, provenance, history and attachment, including legacy doctorVisits, inheriting CP Medical permissions independently of F1."
              : "Clinical covers pre-joining attachment references, blood pressure (BP), weight, prescribed medication, clinic/hospital and medical files, inheriting CP Medical permissions."}
        </span>
        {fitness && !source.view && (
          <span className="mt-1 block">
            CP Medical View is unavailable{operationalFitnessSource
              ? "; the operational Fitness source remains independently denyable."
              : ", and no operational Fitness View source is available."}
          </span>
        )}
        {fitness && (
          <span className="mt-1 block">
            The vessel crew-list expiry summary comes from Vessel View plus Vessel Database View, not CP Medical; a Fitness denial narrows it.
            {!vesselSummarySource ? " Those summary permissions are unavailable for this role." : ""}
          </span>
        )}
        {unavailableActions.length > 0 && (
          <span className="mt-1 block">
            {unavailableSourceActions.length > 0
              ? `${unavailableSourceActions.map(action => actionLabels[action]).join(", ")} unavailable: no matching CP Medical right. `
              : ""}
            {vesselClassifiedRole ? "Create, Edit and Delete are unavailable for vessel-classified roles." : ""}
          </span>
        )}
        {disabled && <span className="mt-1 block">Controls are unavailable while role permissions are loading or saving, or you cannot edit Access Control.</span>}
      </span>
    </span>
  );
}

export function MedicalSectionPermissionEditor({
  source,
  denies,
  operationalFitnessSource,
  vesselSummarySource,
  disabled,
  vesselClassifiedRole,
  onChange,
}: Props) {
  const isDenied = (resource: MedicalResource, action: MedicalAction) =>
    denies.some(denial => denial.resource === resource && denial.action === action);

  const setDenied = (resource: MedicalResource, action: MedicalAction, denied: boolean) => {
    onChange([
      ...denies.filter(item => !(item.resource === resource && item.action === action)),
      ...(denied ? [{ resource, action }] : []),
    ]);
  };

  return (
    <section className="border-b border-gray-200 bg-sky-50/30" data-testid="medical-section-permissions">
      {MEDICAL_PARTS.map((part, index) => {
        const fitness = part.key === FITNESS_RESOURCE;
        const resource = part.key;
        const actionableActions = MEDICAL_ACTIONS.filter(action =>
          (!vesselClassifiedRole || action === "view") &&
          (source[action] || (fitness && action === "view" && operationalFitnessSource)),
        );
        const allowedActions = actionableActions.filter(action => !isDenied(resource, action));
        const allAllowed = actionableActions.length > 0 && allowedActions.length === actionableActions.length;
        const someAllowed = allowedActions.length > 0 && !allAllowed;

        const setAllAllowed = (allowed: boolean) => {
          if (disabled || actionableActions.length === 0) return;
          onChange([
            ...denies.filter(denial =>
              denial.resource !== resource || !actionableActions.includes(denial.action),
            ),
            ...(!allowed
              ? actionableActions
                  .map(action => ({ resource, action }))
              : []),
          ]);
        };

        return (
          <Fragment key={resource}>
          {index === 0 && <div className="border-b border-gray-200 py-2.5 pl-24 text-xs font-medium text-gray-800 sm:pl-28 sm:text-sm" data-testid="medical-f1-group">F1 — Pre-joining medicals</div>}
          <div key={resource} className={rowGrid} data-testid={`medical-permission-row-${resource}`}>
            <div className={`flex min-w-0 items-center gap-1 py-2.5 pr-1 sm:gap-2 sm:pr-2 ${resource === DOCTOR_VISITS_RESOURCE ? "pl-24 sm:pl-28" : "pl-28 sm:pl-32"}`}>
              <span
                className="min-w-0 break-words text-xs font-medium text-gray-800 sm:text-sm"
                data-testid={`medical-label-${resource}`}
              >
                {part.label}
              </span>
              <MedicalRowInfo
                resource={resource}
                fitness={fitness}
                source={source}
                operationalFitnessSource={operationalFitnessSource}
                vesselSummarySource={vesselSummarySource}
                vesselClassifiedRole={vesselClassifiedRole}
                disabled={disabled}
              />
            </div>
            <div className="flex items-center justify-center py-2.5">
              <Checkbox
                aria-label={`Allow all actionable ${part.label} permissions`}
                checked={allAllowed ? true : someAllowed ? "indeterminate" : false}
                disabled={disabled || actionableActions.length === 0}
                onCheckedChange={() => setAllAllowed(!allAllowed)}
                className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:border-[#52baf3] data-[state=checked]:bg-[#52baf3] data-[state=indeterminate]:border-[#52baf3] data-[state=indeterminate]:bg-[#52baf3] disabled:opacity-40"
                data-testid={`medical-select-all-${resource}`}
              />
            </div>
            {MEDICAL_ACTIONS.map(action => {
              const operationalView = fitness && action === "view" && operationalFitnessSource;
              const vesselWriteUnavailable = vesselClassifiedRole && action !== "view";
              const actionable = !vesselWriteUnavailable && (source[action] || operationalView);
              const allowed = actionable && !isDenied(resource, action);
              return (
                <div key={action} className="flex items-center justify-center py-2.5">
                  <Checkbox
                    aria-label={`Allow ${part.label} ${actionLabels[action]}`}
                    checked={allowed}
                    disabled={disabled || !actionable || vesselWriteUnavailable}
                    onCheckedChange={checked => {
                      if (!disabled && actionable && !vesselWriteUnavailable) {
                        setDenied(resource, action, checked !== true);
                      }
                    }}
                    className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:border-[#52baf3] data-[state=checked]:bg-[#52baf3] disabled:opacity-40"
                    data-testid={`medical-deny-${resource}-${action}`}
                  />
                </div>
              );
            })}
          </div>
          </Fragment>
        );
      })}
    </section>
  );
}
