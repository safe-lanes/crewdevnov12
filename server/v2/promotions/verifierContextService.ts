import { sql } from "drizzle-orm";
import {
  BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
  SHIP_NO_MATCH_TENURE_PREFIX,
  type OnboardVerifierHolder,
  type VerifierContext,
} from "../../../shared/v2/promotions/verificationUtils";
import type { PromotionsActorPermissions } from "./accessControl";

function norm(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function formatFullName(parts: Array<string | null | undefined>): string {
  return parts
    .map((p) => norm(p))
    .filter(Boolean)
    .join(" ");
}

async function resolveVesselName(db: any, vesselUuid: string | null): Promise<string | null> {
  if (!vesselUuid) return null;
  try {
    const rows = (
      await db.execute(sql`
        SELECT vessel AS "vesselName"
        FROM master_vessels
        WHERE vessel_uuid = ${vesselUuid}
        LIMIT 1
      `)
    ).rows as Array<{ vesselName: string | null }>;
    return norm(rows[0]?.vesselName) || null;
  } catch {
    return null;
  }
}

async function resolveSeafarerCurrentOnboardAssignment(
  db: any,
  crewMemberId: string,
): Promise<{
  assignUuid: string;
  vesselUuid: string | null;
  vesselName: string | null;
}> {
  const id = norm(crewMemberId);
  if (!id) {
    return {
      assignUuid: BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
      vesselUuid: null,
      vesselName: null,
    };
  }
  const rows = (
    await db.execute(sql`
      SELECT
        a.assign_uuid AS "assignUuid",
        a.vessel_uuid AS "vesselUuid",
        mv.vessel AS "vesselName"
      FROM crew_assignments a
      JOIN crew_members_v2 c ON c.crew_uuid = a.crew_uuid
      LEFT JOIN master_vessels mv ON mv.vessel_uuid = a.vessel_uuid
      WHERE (c.crew_uuid = ${id} OR c.emp_no = ${id})
        AND a.is_current = true
        AND a.assignment_type = 'OnBoard'
        AND NOT COALESCE(a.is_deleted, false)
        AND COALESCE(a.sign_off_date, '') = ''
        AND NOT COALESCE(c.is_deleted, false)
      ORDER BY a.id DESC
      LIMIT 1
    `)
  ).rows as Array<{
    assignUuid: string | null;
    vesselUuid: string | null;
    vesselName: string | null;
  }>;

  const row = rows[0];
  if (!row || !norm(row.assignUuid)) {
    return {
      assignUuid: BETWEEN_CONTRACTS_ASSIGNMENT_KEY,
      vesselUuid: null,
      vesselName: null,
    };
  }
  return {
    assignUuid: norm(row.assignUuid),
    vesselUuid: norm(row.vesselUuid) || null,
    vesselName: norm(row.vesselName) || null,
  };
}

async function resolveDesignationAliases(db: any, designation: string): Promise<Set<string>> {
  const aliases = new Set<string>();
  const trimmed = norm(designation);
  if (!trimmed) return aliases;
  const lower = trimmed.toLowerCase();
  aliases.add(lower);

  try {
    const rankRows = (
      await db.execute(sql`
        SELECT rank_id AS "rankId", rank
        FROM adm_company_ranks_v2
        WHERE COALESCE(is_deleted, false) = false
          AND COALESCE(is_role_row, false) = false
      `)
    ).rows as Array<{ rankId: string | null; rank: string | null }>;

    for (const r of rankRows) {
      const rId = norm(r.rankId);
      const rName = norm(r.rank);
      if (
        (rId && rId.toLowerCase() === lower) ||
        (rName && rName.toLowerCase() === lower)
      ) {
        if (rId) aliases.add(rId.toLowerCase());
        if (rName) aliases.add(rName.toLowerCase());
      }
    }
  } catch {
    // Table may be absent in minimal unit/test schemas; fall back to direct designation match.
  }

  return aliases;
}

async function resolveShipOnboardVerifierMatch(
  db: any,
  vesselUuid: string | null,
  designation: string,
): Promise<{
  onboardMatchStatus: "matched" | "no_match";
  verifierAssignmentUuid: string | null;
  verifierCrewUuid: string | null;
  onboardVerifierName: string | null;
  verifierTenureKey: string | null;
  onboardHolders: OnboardVerifierHolder[];
}> {
  const noMatchTenure = `${SHIP_NO_MATCH_TENURE_PREFIX}${vesselUuid || "unknown"}`;
  if (!vesselUuid || !norm(designation)) {
    return {
      onboardMatchStatus: "no_match",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: noMatchTenure,
      onboardHolders: [],
    };
  }

  const aliases = await resolveDesignationAliases(db, designation);
  if (aliases.size === 0) {
    return {
      onboardMatchStatus: "no_match",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: noMatchTenure,
      onboardHolders: [],
    };
  }

  const onboardRows = (
    await db.execute(sql`
      SELECT
        a.assign_uuid AS "assignUuid",
        a.crew_uuid AS "crewUuid",
        c.first_name AS "firstName",
        c.middle_name AS "middleName",
        c.family_name AS "familyName",
        c.present_rank AS "presentRank"
      FROM crew_assignments a
      JOIN crew_members_v2 c ON c.crew_uuid = a.crew_uuid
      WHERE a.vessel_uuid = ${vesselUuid}
        AND a.is_current = true
        AND a.assignment_type = 'OnBoard'
        AND NOT COALESCE(a.is_deleted, false)
        AND COALESCE(a.sign_off_date, '') = ''
        AND NOT COALESCE(c.is_deleted, false)
    `)
  ).rows as Array<{
    assignUuid: string;
    crewUuid: string;
    firstName: string | null;
    middleName: string | null;
    familyName: string | null;
    presentRank: string | null;
  }>;

  const matchedHolders: OnboardVerifierHolder[] = onboardRows
    .filter((row) => {
      const rankLower = norm(row.presentRank).toLowerCase();
      return rankLower.length > 0 && aliases.has(rankLower);
    })
    .map((row) => ({
      assignUuid: norm(row.assignUuid),
      crewUuid: norm(row.crewUuid),
      fullName: formatFullName([row.firstName, row.middleName, row.familyName]) || norm(row.crewUuid),
    }))
    .filter((h) => Boolean(h.assignUuid))
    .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.assignUuid.localeCompare(b.assignUuid));

  if (matchedHolders.length === 0) {
    return {
      onboardMatchStatus: "no_match",
      verifierAssignmentUuid: null,
      verifierCrewUuid: null,
      onboardVerifierName: null,
      verifierTenureKey: noMatchTenure,
      onboardHolders: [],
    };
  }

  if (matchedHolders.length === 1) {
    const sole = matchedHolders[0];
    return {
      onboardMatchStatus: "matched",
      verifierAssignmentUuid: sole.assignUuid,
      verifierCrewUuid: sole.crewUuid,
      onboardVerifierName: sole.fullName,
      verifierTenureKey: sole.assignUuid,
      onboardHolders: matchedHolders,
    };
  }

  // Handover overlap (2+ holders onboard in this position): return all holders for explicit selection.
  return {
    onboardMatchStatus: "matched",
    verifierAssignmentUuid: null,
    verifierCrewUuid: null,
    onboardVerifierName: null,
    verifierTenureKey: null,
    onboardHolders: matchedHolders,
  };
}

/**
 * Resolves the authoritative Stage 3 verifier context exclusively from the authenticated
 * session (master_users) and onboard crew_assignments records — never from request bodies.
 */
export async function resolveVerifierContext(
  db: any,
  actor: PromotionsActorPermissions,
  crewMemberId: string,
): Promise<VerifierContext> {
  let userRow: {
    userUuid: string | null;
    email: string | null;
    fullname: string | null;
    displayName: string | null;
    firstname: string | null;
    lastname: string | null;
    userType: string | null;
    designation: string | null;
    role: string | null;
  } | null = null;

  if (actor.masterUserId != null) {
    const rows = (
      await db.execute(sql`
        SELECT
          user_uuid AS "userUuid",
          email,
          fullname,
          display_name AS "displayName",
          firstname,
          lastname,
          user_type AS "userType",
          designation,
          role
        FROM master_users
        WHERE id = ${actor.masterUserId}
        LIMIT 1
      `)
    ).rows;
    userRow = rows[0] ?? null;
  }

  const verifierUserUuid = norm(userRow?.userUuid) || norm(actor.actorUuid) || null;
  const verifierLogin =
    norm(userRow?.email).toLowerCase() || norm(actor.actorLogin).toLowerCase() || null;
  const rawUserType = norm(userRow?.userType) || (actor.isShipUser ? "Ship" : "Office");
  const designation = norm(userRow?.designation) || norm(actor.roleName);
  const seafarerAssign = await resolveSeafarerCurrentOnboardAssignment(db, crewMemberId);

  if (actor.isShipUser) {
    let vesselUuid: string | null = null;
    let vesselName: string | null = null;

    if (
      seafarerAssign.vesselUuid &&
      actor.vesselScope.includes(seafarerAssign.vesselUuid)
    ) {
      vesselUuid = seafarerAssign.vesselUuid;
      vesselName = seafarerAssign.vesselName || (await resolveVesselName(db, vesselUuid));
    } else if (actor.vesselScope.length > 0) {
      vesselUuid = actor.vesselScope[0];
      vesselName = await resolveVesselName(db, vesselUuid);
    }

    const onboardMatch = await resolveShipOnboardVerifierMatch(db, vesselUuid, designation);

    return {
      userType: "Ship",
      rawUserType,
      verifierUserUuid,
      verifierLogin,
      roleId: actor.roleId,
      roleName: actor.roleName,
      designation,
      officeName: null,
      vesselUuid,
      vesselName,
      seafarerAssignmentUuid: seafarerAssign.assignUuid,
      onboardMatchStatus: onboardMatch.onboardMatchStatus,
      verifierAssignmentUuid: onboardMatch.verifierAssignmentUuid,
      verifierCrewUuid: onboardMatch.verifierCrewUuid,
      onboardVerifierName: onboardMatch.onboardVerifierName,
      verifierTenureKey: onboardMatch.verifierTenureKey,
      onboardHolders: onboardMatch.onboardHolders,
    };
  }

  const officeName =
    norm(userRow?.fullname) ||
    norm(userRow?.displayName) ||
    formatFullName([userRow?.firstname, userRow?.lastname]) ||
    verifierLogin ||
    "Office User";

  return {
    userType: "Office",
    rawUserType,
    verifierUserUuid,
    verifierLogin,
    roleId: actor.roleId,
    roleName: actor.roleName,
    designation,
    officeName,
    vesselUuid: null,
    vesselName: null,
    seafarerAssignmentUuid: seafarerAssign.assignUuid,
    onboardMatchStatus: "office",
    verifierAssignmentUuid: null,
    verifierCrewUuid: null,
    onboardVerifierName: null,
    verifierTenureKey: verifierUserUuid,
    onboardHolders: [],
  };
}
