import {
  WageScalesRepository,
  CbaReferenceRepository,
  PayElementsRepository,
  type WageScaleLineInput,
} from "../repositories";
import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { withAccountDb } from "../accountDbScope";
import { coordinateAccounts } from "../accountCoordination";
import { applyRevisionOvertimeEffects } from "./revisionOvertimeService";
import type {
  AccWageScaleV2,
  AccWageScaleLineV2,
  InsertAccWageScaleV2,
} from "../../../../shared/v2/accounts/types";
import { applyAuditUser } from "./auditUtils";
import { scaleCellKey } from "../../../../shared/v2/accounts/payElementEffectivePeriod";
import { assertEffectivePayElement } from "./payElementEffectivePeriod";
import {
  getRevisionDateError,
  getWageScaleDateError,
  shiftIsoDate,
  type PredecessorAdjustment,
} from "../../../../shared/v2/accounts/wageScaleRevisionDates";

const wageScalesRepository = new WageScalesRepository();
const cbaReferenceRepository = new CbaReferenceRepository();
const payElementsRepository = new PayElementsRepository();

function validationError(message: string): Error {
  const err: any = new Error(message);
  err.code = "VALIDATION";
  return err;
}

function conflictError(message: string): Error {
  const err: any = new Error(message);
  err.code = "CONFLICT";
  return err;
}

function validateEffectiveDates(
  effectiveFrom: string | null | undefined,
  effectiveTo: string | null | undefined,
  revision = false,
  activation = false,
): void {
  const error = getWageScaleDateError(effectiveFrom, effectiveTo, { revision, activation });
  if (error) throw validationError(error);
}

/** A CBA floor violation for a single scale line. */
export type FloorViolation = {
  scaleLineUuid: string;
  rankId: string;
  payElementUuid: string;
  elementCode: string | null;
  elementName: string | null;
  scaleAmount: number;
  cbaName: string | null;
  cbaMinimum: number;
  deficit: number;
  currency: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);

/** True when a date string falls within an inclusive, possibly-open window. */
function inWindow(
  ref: string,
  from: string | null,
  to: string | null,
): boolean {
  if (from && ref < from) return false;
  if (to && ref > to) return false;
  return true;
}

/** True when two inclusive, possibly-open date windows overlap. */
/**
 * A wage scale applies to exactly one scope: an individual vessel, a SAIL
 * Additional Group, or fleet-wide (neither). Vessel Type is legacy only and
 * can no longer be set.
 */
function validateAndNormalizeScope(
  vesselTypeUuid: string | null | undefined,
  vesselUuid: string | null | undefined,
  vesselGroupUuid: string | null | undefined,
): { vesselTypeUuid: null; vesselUuid: string | null; vesselGroupUuid: string | null } {
  if (vesselTypeUuid) {
    throw validationError("Vessel Type can no longer be used as a wage scale scope.");
  }
  const vessel = vesselUuid || null;
  const group = vesselGroupUuid || null;
  if (vessel && group) {
    throw validationError("Choose either a vessel or a vessel group, not both.");
  }
  return { vesselTypeUuid: null, vesselUuid: vessel, vesselGroupUuid: group };
}

function windowsOverlap(
  aFrom: string | null,
  aTo: string | null,
  bFrom: string | null,
  bTo: string | null,
): boolean {
  if (aTo && bFrom && aTo < bFrom) return false;
  if (bTo && aFrom && bTo < aFrom) return false;
  return true;
}

export const wageScalesService = {
  async getAll(filters?: {
    status?: string;
  }): Promise<(AccWageScaleV2 & { lineCount: number })[]> {
    const [scales, counts] = await Promise.all([
      wageScalesRepository.findAll(filters),
      wageScalesRepository.lineCounts(),
    ]);
    return scales.map((s) => ({ ...s, lineCount: counts[s.scaleUuid] ?? 0 }));
  },

  async getByUuidOrThrow(scaleUuid: string): Promise<AccWageScaleV2> {
    const record = await wageScalesRepository.findByUuid(scaleUuid);
    if (!record) {
      throw new Error(`Wage scale not found: ${scaleUuid}`);
    }
    return record;
  },

  /**
   * True when the scale is referenced (wage_scale_uuid) by at least one
   * non-cancelled engagement on one of the given vessels. Used to scope
   * Ship-actor wage-scale detail reads to their own vessel's scales.
   */
  async isReferencedByVessels(
    scaleUuid: string,
    vesselUuids: string[],
  ): Promise<boolean> {
    if (vesselUuids.length === 0) return false;
    const { getDb } = await import("../../db");
    const { accEngagementsV2 } = await import(
      "../../../../shared/v2/accounts/schema"
    );
    const { and, eq, ne, inArray } = await import("drizzle-orm");
    const db = getDb();
    const rows = await db
      .select({ engagementUuid: accEngagementsV2.engagementUuid })
      .from(accEngagementsV2)
      .where(
        and(
          eq(accEngagementsV2.wageScaleUuid, scaleUuid),
          inArray(accEngagementsV2.vesselUuid, vesselUuids),
          ne(accEngagementsV2.status, "cancelled"),
        ),
      )
      .limit(1);
    return rows.length > 0;
  },

  async getDetail(scaleUuid: string): Promise<{
    scale: AccWageScaleV2;
    lines: AccWageScaleLineV2[];
    supersedes: { scaleUuid: string; scaleName: string; effectiveFrom: string | null; effectiveTo: string | null } | null;
  }> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    const [lines, predecessor] = await Promise.all([
      wageScalesRepository.findLinesByScale(scaleUuid),
      wageScalesRepository.findPredecessor(scaleUuid),
    ]);
    return {
      scale,
      lines,
      supersedes: predecessor
        ? {
            scaleUuid: predecessor.scaleUuid,
            scaleName: predecessor.scaleName,
            effectiveFrom: predecessor.effectiveFrom,
            effectiveTo: predecessor.effectiveTo,
          }
        : null,
    };
  },

  async create(
    data: Omit<InsertAccWageScaleV2, "scaleUuid"> & { auditUserUuid?: string },
  ): Promise<AccWageScaleV2> {
    if (!data.scaleName) throw validationError("Scale name is required");
    if (!data.currency) throw validationError("Currency is required");
    validateEffectiveDates(data.effectiveFrom, data.effectiveTo);
    const scope = validateAndNormalizeScope(
      data.vesselTypeUuid,
      data.vesselUuid,
      data.vesselGroupUuid,
    );
    const dataWithAudit = applyAuditUser({ ...data, ...scope, status: "draft" }, true);
    return wageScalesRepository.create(dataWithAudit);
  },

  async update(
    scaleUuid: string,
    data: Partial<InsertAccWageScaleV2> & { auditUserUuid?: string },
  ): Promise<AccWageScaleV2> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    if (scale.status !== "draft") {
      throw validationError("Only draft wage scales can be edited.");
    }
    if (data.status !== undefined && data.status !== "draft") {
      throw validationError("Use the activation action to change a draft's status.");
    }
    const predecessor = await wageScalesRepository.findPredecessor(scaleUuid);
    const from = data.effectiveFrom === undefined ? scale.effectiveFrom : data.effectiveFrom;
    const to = data.effectiveTo === undefined ? scale.effectiveTo : data.effectiveTo;
    validateEffectiveDates(from, to, !!predecessor);
    if (predecessor && from) {
      const error = getRevisionDateError(predecessor, from);
      if (error) throw validationError(error);
    }
    if (
      (from || null) !== (scale.effectiveFrom || null) ||
      (to || null) !== (scale.effectiveTo || null)
    ) {
      const lines = await wageScalesRepository.findLinesByScale(scaleUuid);

      for (const uuid of new Set(lines.map((line) => line.payElementUuid))) {
        await assertEffectivePayElement(
          uuid,
          { effectiveFrom: from, effectiveTo: to },
          ["scale_lookup", "rate_times_qty"],
        );
      }
    }
    const scopePassed =
      data.vesselTypeUuid !== undefined ||
      data.vesselUuid !== undefined ||
      data.vesselGroupUuid !== undefined;
    const scope = scopePassed
      ? validateAndNormalizeScope(
          data.vesselTypeUuid,
          data.vesselUuid === undefined ? scale.vesselUuid : data.vesselUuid,
          data.vesselGroupUuid === undefined ? scale.vesselGroupUuid : data.vesselGroupUuid,
        )
      : {};
    const dataWithAudit = applyAuditUser({ ...data, ...scope }, false);
    const updated = await wageScalesRepository.update(scaleUuid, dataWithAudit);
    if (!updated) throw new Error(`Failed to update wage scale: ${scaleUuid}`);
    return updated;
  },

  async delete(scaleUuid: string): Promise<void> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    if (scale.status !== "draft") {
      throw validationError("Only draft scales can be deleted");
    }
    const success = await wageScalesRepository.softDelete(scaleUuid);
    if (!success) throw new Error(`Failed to delete wage scale: ${scaleUuid}`);
  },

  async replaceLines(
    scaleUuid: string,
    lines: WageScaleLineInput[],
    auditUserUuid?: string,
  ): Promise<AccWageScaleLineV2[]> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    if (scale.status !== "draft") {
      throw validationError("Scale lines are immutable once the scale is active");
    }
    const predecessor = await wageScalesRepository.findPredecessor(scaleUuid);
    validateEffectiveDates(scale.effectiveFrom, scale.effectiveTo, !!predecessor);
    if (predecessor && scale.effectiveFrom) {
      const error = getRevisionDateError(predecessor, scale.effectiveFrom);
      if (error) throw validationError(error);
    }
    // Reject references to non-existent pay elements up front.
    const elements = await payElementsRepository.findAll();
    const validUuids = new Set(elements.map((e) => e.payElementUuid));
    // Detect duplicate cells before hitting the unique index (matrix paste / bug).
    const seen = new Set<string>();
    for (const line of lines) {
      if (!validUuids.has(line.payElementUuid)) {
        throw validationError(
          `A line references an unknown pay element: ${line.payElementUuid}`,
        );
      }
      const key = [
        line.rankId,
        line.nationalityUuid ?? "",
        line.experienceMinMonths ?? "",
        line.payElementUuid,
      ].join("|");
      if (seen.has(key)) {
        throw validationError(
          `Duplicate line for rank ${line.rankId} and the same pay element (nationality/experience). Each rank + pay element + nationality + experience combination must be unique.`,
        );
      }
      seen.add(key);
    }
    const existingLines =
      await wageScalesRepository.findLinesByScale(scaleUuid);
    const existingKeys = new Set(existingLines.map(scaleCellKey));
    const addedElementUuids = new Set(
      lines
        .filter((line) => !existingKeys.has(scaleCellKey(line)))
        .map((line) => line.payElementUuid),
    );

    for (const uuid of addedElementUuids) {
      await assertEffectivePayElement(
        uuid,
        scale,
        ["scale_lookup", "rate_times_qty"],
      );
    }
    return wageScalesRepository.replaceLines(scaleUuid, lines, auditUserUuid);
  },

  /** Compare each live line to the strongest applicable CBA minimum. */
  async floorCheck(scaleUuid: string): Promise<FloorViolation[]> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    const [lines, cbaRows, payElements] = await Promise.all([
      wageScalesRepository.findLinesByScale(scaleUuid),
      cbaReferenceRepository.findAll(),
      payElementsRepository.findAll(),
    ]);
    const peMap = new Map(payElements.map((p) => [p.payElementUuid, p]));
    const ref = scale.effectiveFrom ?? today();
    const violations: FloorViolation[] = [];

    for (const line of lines) {
      if (line.amount == null) continue;
      const scaleAmount = Number(line.amount);
      if (Number.isNaN(scaleAmount)) continue;
      const pe = peMap.get(line.payElementUuid);

      let bestMin: number | null = null;
      let bestCba: (typeof cbaRows)[number] | null = null;
      for (const cba of cbaRows) {
        if (cba.currency && scale.currency && cba.currency !== scale.currency)
          continue;
        if (cba.rankId && cba.rankId !== line.rankId) continue;
        const elementMatch = cba.payElementUuid
          ? cba.payElementUuid === line.payElementUuid
          : !!(cba.category && pe && cba.category === pe.category);
        if (!elementMatch) continue;
        if (!inWindow(ref, cba.effectiveFrom, cba.effectiveTo)) continue;
        if (cba.minimumAmount == null) continue;
        const min = Number(cba.minimumAmount);
        if (Number.isNaN(min)) continue;
        if (bestMin == null || min > bestMin) {
          bestMin = min;
          bestCba = cba;
        }
      }

      if (bestMin != null && scaleAmount < bestMin) {
        violations.push({
          scaleLineUuid: line.scaleLineUuid,
          rankId: line.rankId,
          payElementUuid: line.payElementUuid,
          elementCode: pe?.code ?? null,
          elementName: pe?.name ?? null,
          scaleAmount,
          cbaName: bestCba?.cbaName ?? null,
          cbaMinimum: bestMin,
          deficit: Number((bestMin - scaleAmount).toFixed(2)),
          currency: scale.currency ?? null,
        });
      }
    }
    return violations;
  },

  async activate(
    scaleUuid: string,
    opts: {
      acknowledge?: boolean;
      auditUserUuid?: string;
      predecessorAdjustment?: PredecessorAdjustment;
    },
  ) {
    return coordinateAccounts("exclusive", () =>
      getDb().transaction(async (tx: any) => withAccountDb(tx, async () => {
        await tx.execute(sql`LOCK TABLE acc_wage_scales_v2, acc_wage_scale_lines_v2,
          acc_pay_elements_v2, acc_tenant_config_v2, acc_engagements_v2,
          acc_engagement_phases_v2, acc_engagement_pay_elements_v2,
          acc_monthly_transactions_v2, acc_portage_bills_v2, acc_settlements_v2,
          acc_cba_reference_v2, crew_members_v2, promo_execution_ledger_v2
          IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
        const predecessor = await wageScalesRepository.findPredecessor(scaleUuid);
        const scale = await this.getByUuidOrThrow(scaleUuid);
        validateEffectiveDates(scale.effectiveFrom, scale.effectiveTo, !!predecessor, true);
        const from = scale.effectiveFrom!;
        if (predecessor) {
          const error = getRevisionDateError(predecessor, from);
          if (error) throw validationError(error);
          const confirmation = opts.predecessorAdjustment;
          if (!confirmation ||
              confirmation.predecessorUuid !== predecessor.scaleUuid ||
              confirmation.previousEffectiveTo !== predecessor.effectiveTo ||
              confirmation.revisionEffectiveFrom !== from ||
              confirmation.nextEffectiveTo !== shiftIsoDate(from, -1)) {
            throw conflictError("Review and confirm the current predecessor-date adjustment.");
          }
        }
        const result = await this.activateCore(scaleUuid, opts);
        const overtime = predecessor
          ? await applyRevisionOvertimeEffects(result.scale, opts.auditUserUuid)
          : { corrected: 0, protected: 0 };
        return { ...result, overtime };
      })),
    ).catch((error: any) => {
      if (error?.code === "55P03") {
        throw conflictError("Wage inputs are being changed. Please retry activation.");
      }
      throw error;
    });
  },

  async activateCore(
    scaleUuid: string,
    opts: { acknowledge?: boolean; auditUserUuid?: string },
  ): Promise<{ scale: AccWageScaleV2; violations: FloorViolation[] }> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    if (scale.status !== "draft") {
      throw validationError("Only draft scales can be activated");
    }
    const lines = await wageScalesRepository.findLinesByScale(scaleUuid);
    if (lines.length === 0) {
      throw validationError("Cannot activate a scale with no lines");
    }

    // A revision (a scale that supersedes another) is unreachable by the
    // wage engine's supersession chain unless it carries an Effective From
    // date — refuse to activate it in that state (Task 148).
    const predecessor = await wageScalesRepository.findPredecessor(scaleUuid);
    if (predecessor && !scale.effectiveFrom) {
      throw validationError(
        `This scale supersedes "${predecessor.scaleName}" and needs a valid effective start month before activation.`,
      );
    }

    if (predecessor) {
      const dateError = getRevisionDateError(
        predecessor,
        scale.effectiveFrom,
      );
      if (dateError) {
        throw validationError(dateError);
      }
    }

    // NOTE: the DB partial-unique index guards one active scale per non-null
    // scope, but treats NULLs as distinct — so two fleet-wide (both scope
    // columns NULL) scales can race past this check. Acceptable for a low-
    // concurrency admin screen; the overlap check below is the primary guard.
    const activeSameScope = await wageScalesRepository.findActiveByScope(
      scale.vesselUuid,
      scale.vesselGroupUuid,
    );
    const overlapping = activeSameScope.filter(
      (s) =>
        s.scaleUuid !== scaleUuid &&
        s.scaleUuid !== predecessor?.scaleUuid &&
        windowsOverlap(
          s.effectiveFrom,
          s.effectiveTo,
          scale.effectiveFrom,
          scale.effectiveTo,
        ),
    );
    if (overlapping.length > 0) {
      throw conflictError(
        "An active scale already exists for this vessel/group/fleet-wide scope with an overlapping effectivity period",
      );
    }

    const violations = await this.floorCheck(scaleUuid);
    if (violations.length > 0 && !opts.acknowledge) {
      const err: any = new Error(
        "Scale has lines below CBA minimums; acknowledge to activate anyway",
      );
      err.code = "FLOOR_VIOLATIONS";
      err.violations = violations;
      throw err;
    }

    const patch: Record<string, unknown> = { status: "active" };
    if (violations.length > 0 && opts.acknowledge) {
      patch.floorAckByUuid = opts.auditUserUuid ?? null;
      patch.floorAckAt = today();
      patch.floorViolations = violations;
    }

    try {
      const activationPatch = applyAuditUser(
        { ...patch, auditUserUuid: opts.auditUserUuid },
        false,
      );
      const updated = predecessor
        ? await wageScalesRepository.activateRevisionInTransaction(
            scale,
            predecessor.scaleUuid,
            activationPatch,
          )
        : await wageScalesRepository.update(
            scaleUuid,
            activationPatch,
          );
      if (!updated) throw new Error(`Failed to activate wage scale: ${scaleUuid}`);
      return { scale: updated, violations };
    } catch (e: any) {
      if (e?.code === "23505") {
        throw conflictError(
          "An active scale already exists for this vessel type/group",
        );
      }
      throw e;
    }
  },

  /** Clone an active scale into a linked draft; keep the original active. */
  async supersede(
    scaleUuid: string,
    opts: {
      effectiveTo?: string;
      effectiveFrom?: string;
      auditUserUuid?: string;
    },
  ): Promise<AccWageScaleV2> {
    const scale = await this.getByUuidOrThrow(scaleUuid);
    if (scale.status !== "active") {
      throw validationError("Only active scales can be superseded");
    }
    // Task 148: a revision without an Effective From date can never be
    // reached by the wage engine's supersession chain — require it up front.
    if (!opts.effectiveFrom) {
      throw validationError(
        "Effective From is required for the new revision — without it, wage calculation can never switch to the revision.",
      );
    }
    const dateError = getRevisionDateError(
      scale,
      opts.effectiveFrom,
    );
    if (dateError) {
      throw validationError(dateError);
    }
    return wageScalesRepository.supersedeInTransaction(
      scale,
      opts.effectiveFrom,
      opts.auditUserUuid,
    );
  },
};
