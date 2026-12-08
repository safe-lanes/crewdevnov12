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
export const BRIEFING_HELP = "G1/G2 records, history, answers, signatures and files, and the Crew Database G3 view inherit Crew Database rights. Also shown in operational Company Forms (Recruitment, Vessel, Rotation). Controlled by those screens' rows.";
