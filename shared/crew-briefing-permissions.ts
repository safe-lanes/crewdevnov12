export const BRIEFING_RESOURCE = "crew_database.briefing" as const;
export const BRIEFING_LABEL = "G — Briefing & debriefing";
export const BRIEFING_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type BriefingAction = typeof BRIEFING_ACTIONS[number];
export type BriefingRights = Record<BriefingAction, boolean>;
export type BriefingDenial = { resource: typeof BRIEFING_RESOURCE; action: BriefingAction };
export const noBriefingRights = (): BriefingRights => ({ view:false, create:false, edit:false, delete:false });
export function effectiveBriefingRights(source: BriefingRights, denies: readonly BriefingDenial[]): BriefingRights {
  const viewDenied=denies.some(d=>d.action==="view");
  return Object.fromEntries(BRIEFING_ACTIONS.map(action =>
    [action, source[action] && !denies.some(d => d.action===action)&&!(action!=="view"&&viewDenied)])) as BriefingRights;
}
export const BRIEFING_HELP = "Covers G1/G2 briefing and debriefing records, histories, answers, signatures and files and the Crew Database G3 Company Forms view; Company Forms operational authority is separate, and a G denial narrows the Crew Database view of it only.";
