import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { getDb } from "../../db";
import {
  crewBriefings,
  crewDebriefings,
  crewMembersV2,
  crewSeaService,
  crewTerminations,
} from "../../../../shared/v2/crew-pool/schema";
import { candSeaService, recruitmentCandidatesV2 } from "../../../../shared/v2/recruitment/schema";

/**
 * Rank ID conversion, Stage 3: Crew Pool and Recruitment records read with rank names taken
 * live from Rank Master through their saved codes (a position number such as AB_2 is kept).
 * Each result has the same fields as before, so every existing reader keeps working.
 * Names without a code are returned exactly as saved.
 */
const live = (name: unknown, code: unknown): SQL<string | null> =>
  sql<string | null>`rank_live_text(${name}, ${code})`;

export const liveCrewMemberColumns = {
  ...getTableColumns(crewMembersV2),
  presentRank: live(crewMembersV2.presentRank, crewMembersV2.presentRankId),
  rankAppliedFor: live(crewMembersV2.rankAppliedFor, crewMembersV2.rankAppliedForId),
};

export const liveCandidateColumns = {
  ...getTableColumns(recruitmentCandidatesV2),
  presentRank: live(recruitmentCandidatesV2.presentRank, recruitmentCandidatesV2.presentRankId),
  rankAppliedFor: live(recruitmentCandidatesV2.rankAppliedFor, recruitmentCandidatesV2.rankAppliedForId),
};

export const liveCrewSeaServiceColumns = {
  ...getTableColumns(crewSeaService),
  rank: live(crewSeaService.rank, crewSeaService.rankId),
};

export const liveCandSeaServiceColumns = {
  ...getTableColumns(candSeaService),
  rank: live(candSeaService.rank, candSeaService.rankId),
};

export const liveCrewTerminationColumns = {
  ...getTableColumns(crewTerminations),
  rankIdSnapshot: live(crewTerminations.rankIdSnapshot, crewTerminations.rankSnapshotId),
};

export const liveCrewBriefingColumns = {
  ...getTableColumns(crewBriefings),
  joiningRank: live(crewBriefings.joiningRank, crewBriefings.joiningRankId),
};

export const liveCrewDebriefingColumns = {
  ...getTableColumns(crewDebriefings),
  rankServed: live(crewDebriefings.rankServed, crewDebriefings.rankServedId),
};

/** Live rank name expressions for explicit field lists. */
export const liveRankText = {
  crewPresentRank: live(crewMembersV2.presentRank, crewMembersV2.presentRankId),
  crewRankAppliedFor: live(crewMembersV2.rankAppliedFor, crewMembersV2.rankAppliedForId),
  candidatePresentRank: live(recruitmentCandidatesV2.presentRank, recruitmentCandidatesV2.presentRankId),
  candidateRankAppliedFor: live(recruitmentCandidatesV2.rankAppliedFor, recruitmentCandidatesV2.rankAppliedForId),
  crewSeaServiceRank: live(crewSeaService.rank, crewSeaService.rankId),
  briefingJoiningRank: live(crewBriefings.joiningRank, crewBriefings.joiningRankId),
  debriefingRankServed: live(crewDebriefings.rankServed, crewDebriefings.rankServedId),
};

/**
 * Names as they are shown today: each value is resolved with the shared matching rule and
 * returned as its current Rank Master label (a position number such as AB_2 is kept).
 * Unmatched values come back exactly as given. Comparing these with the live columns above
 * keeps every comparison exact while following renames.
 */
export async function toLiveRankNames(
  values: Array<string | null | undefined>,
  db: any = getDb(),
): Promise<Map<string, string>> {
  const distinct = Array.from(new Set(values.filter((v): v is string => typeof v === "string" && v !== "")));
  const result = new Map<string, string>();
  if (distinct.length === 0) return result;
  const rows = await db.execute(sql`
    SELECT v.value, rank_live_text(v.value, resolve_rank_code(v.value)) AS live
    FROM unnest(ARRAY[${sql.join(distinct.map((value) => sql`${value}`), sql`, `)}]::text[]) AS v(value)`);
  for (const row of rows.rows as any[]) result.set(row.value, row.live ?? row.value);
  return result;
}
