import { Checkbox } from "@/components/ui/checkbox";
import { FITNESS_RESOURCE, CLINICAL_RESOURCE, MEDICAL_ACTIONS, MEDICAL_PARTS, effectiveMedicalRights } from "@shared/crew-medical-permissions";
import type { MedicalAction, MedicalDenial, MedicalRights, MedicalResource } from "@shared/crew-medical-permissions";

type Props = {
  source: MedicalRights;
  denies: MedicalDenial[];
  operationalFitnessSource: boolean;
  vesselSummarySource: boolean;
  disabled: boolean;
  vesselClassifiedRole: boolean;
  onChange: (next: MedicalDenial[]) => void;
};

const actionLabels: Record<MedicalAction, string> = { view: "View", create: "Create", edit: "Edit", delete: "Delete" };
const columns = "grid grid-cols-[minmax(160px,1fr)_repeat(5,minmax(58px,1fr))] items-stretch border-b border-gray-200";

export function MedicalSectionPermissionEditor({
  source, denies, operationalFitnessSource, vesselSummarySource, disabled, vesselClassifiedRole, onChange,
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
      <div className="min-h-9 border-b border-gray-200 bg-sky-50/70 px-4 py-2 text-xs font-semibold text-gray-700 sm:text-sm" data-testid="medical-section-heading">
        F — Medical
      </div>
      {MEDICAL_PARTS.map(part => {
        const fitness = part.key === FITNESS_RESOURCE;
        const resource = part.key;
        const inherited = effectiveMedicalRights(source, [], resource);
        const fitnessViewDenied = isDenied(FITNESS_RESOURCE, "view");
        return (
          <div key={resource} className={columns} data-testid={`medical-permission-row-${resource}`}>
            <div className="min-w-0 py-2 pl-8 pr-2 sm:pl-12">
              <span className="block text-xs font-medium leading-4 text-gray-800 sm:text-sm">{part.label}</span>
              {fitness && (
                <>
                  <p className="mt-1 max-w-2xl text-[10px] leading-3 text-gray-600 sm:text-[11px] sm:leading-4">
                    Vessel crew-list medical-expiry summary is sourced from Vessel View plus Vessel Database View, not CP Medical. A Fitness View denial also narrows that independently authorised summary.
                  </p>
                  <p className="mt-1 text-[10px] leading-3 text-gray-600 sm:text-[11px] sm:leading-4" data-testid="medical-vessel-summary-source">
                    Current Vessel View + Vessel Database View source: {vesselSummarySource ? "available" : "unavailable"}; Fitness View denial: {fitnessViewDenied ? "in effect" : "not in effect"}.
                  </p>
                </>
              )}
            </div>
            <div aria-hidden="true" />
            {MEDICAL_ACTIONS.map(action => {
              const denied = isDenied(resource, action);
              const operationalView = fitness && action === "view" && operationalFitnessSource;
              const actionable = inherited[action] || operationalView;
              const vesselWriteUnavailable = vesselClassifiedRole && action !== "view";
              const status = denied ? "Denied" : inherited[action] ? "Inherited — allowed" : "Inherited — unavailable";
              const reason = vesselWriteUnavailable
                ? "Create, Edit and Delete are unavailable for vessel-classified roles."
                : !actionable
                ? `No CP Medical ${actionLabels[action]} right is available to deny.`
                : "Select to deny this inherited permission; this control cannot grant access.";
              return (
                <div key={action} className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-center ${!actionable || disabled || vesselWriteUnavailable ? "text-gray-400" : "text-gray-700"}`}>
                  <span className="text-[9px] font-semibold leading-3 text-gray-600 sm:text-[10px]">{actionLabels[action]}</span>
                  <span className="min-h-6 text-[9px] leading-3 sm:text-[10px]" data-testid={`medical-status-${resource}-${action}`}>
                    {status}
                  </span>
                  <Checkbox
                    aria-label={`Deny ${part.label} ${actionLabels[action]}`}
                    checked={denied}
                    disabled={disabled || !actionable || vesselWriteUnavailable}
                    title={reason}
                    onCheckedChange={checked => setDenied(resource, action, checked === true)}
                    className="h-[18px] w-[18px] border-gray-300 data-[state=checked]:border-[#52baf3] data-[state=checked]:bg-[#52baf3] disabled:opacity-40"
                    data-testid={`medical-deny-${resource}-${action}`}
                  />
                  <span className="text-[9px] leading-3 text-gray-500">CP Medical · Crew Database source</span>
                  {fitness && action === "view" && operationalFitnessSource && (
                    <span className="max-w-[9rem] text-[9px] leading-3 text-gray-600" data-testid="medical-operational-effective-result">
                      Operational Fitness source: {denied ? "Denied" : "Allowed"}
                    </span>
                  )}
                  {(!actionable || vesselWriteUnavailable) && <span className="max-w-[8rem] text-[9px] leading-3 text-gray-500">{reason}</span>}
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="px-4 py-2 text-[10px] leading-4 text-gray-600 sm:text-xs">
        Medical section controls are deny-only. Current effective rights: Fitness View {effectiveMedicalRights(source, denies, FITNESS_RESOURCE).view || operationalFitnessSource && !isDenied(FITNESS_RESOURCE, "view") ? "allowed" : "denied"}; Clinical View {effectiveMedicalRights(source, denies, CLINICAL_RESOURCE).view ? "allowed" : "denied"}.
        {vesselClassifiedRole ? " Vessel-classified roles may deny View only; Create, Edit and Delete are unavailable." : ""}
      </p>
    </section>
  );
}
