import { getDb } from "../../db";
import { resolveRankCodes } from "./rankDirectory";

/**
 * Rank ID conversion, Stage 4: one shared Officer-of-the-Watch list (previously copied in
 * three places with identical contents). A sea-service record counts as OOW time when its
 * saved name is in this list (exactly as before) or when its Rank Master code is the code
 * of a name in this list, so OOW time is still counted after a rank is renamed.
 */
export const OOW_RANK_NAMES: ReadonlySet<string> = new Set([
  "chief officer", "c/o", "first mate", "1st mate", "first officer", "1st officer",
  "2nd officer", "second officer", "2/o",
  "3rd officer", "third officer", "3/o",
  "2nd engineer", "second engineer", "2/e",
  "3rd engineer", "third engineer", "3/e",
  "4th engineer", "fourth engineer", "4/e",
  "junior officer", "jr. officer", "jr officer",
]);

/**
 * Codes of the OOW ranks, worked out with the shared matching rule (label, official name,
 * earlier labels from rename history). Names with no single matching rank add no code.
 * Load once per request or calculation.
 */
export async function loadOowRankCodes(db: any = getDb()): Promise<Set<string>> {
  const resolved = await resolveRankCodes(Array.from(OOW_RANK_NAMES), db);
  const codes = new Set<string>();
  resolved.forEach((code) => {
    if (code) codes.add(code);
  });
  return codes;
}

export function isOowSeaService(
  savedRank: string | null | undefined,
  rankCode: string | null | undefined,
  oowCodes: ReadonlySet<string>,
): boolean {
  if (OOW_RANK_NAMES.has((savedRank ?? "").toLowerCase().trim())) return true;
  return !!rankCode && oowCodes.has(rankCode);
}
