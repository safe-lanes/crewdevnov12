import { FormsRepository } from "../repositories/formsRepository";
import { FormVersionsRepository } from "../repositories/formVersionsRepository";
import { RankGroupsRepository } from "../repositories/rankGroupsRepository";
import { applyAuditUser } from "../utils/auditUser";
import { getDb } from "../../db";
import { copyFormVersionStructure } from "./formStructureService";
import { formStructureRepository } from "../repositories/formStructureRepository";
import { frmFormParts } from "../../../../shared/v2/forms-engine/schema";
import { frmSubjectStages } from "../../../../shared/v2/forms-engine/subjectRegistry";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { AdmFormV2, InsertAdmFormV2, AdmFormVersionV2, InsertAdmFormVersionV2, CreateCompanyFormV2Response } from "../../../../shared/v2/admin/types";
import { getBaseRank } from "../../../../shared/crew-mapping";
import { rankListEntries, resolveRankEntries, sameRank, type RankListEntry } from "../../shared/ranks/liveRankColumns";
import { validateStoredEffectivenessConfiguration } from "../../../../shared/appraisal-effectiveness";
import { v4 as uuidv4 } from "uuid";
import { validatePersistedCompanyFormLifecycle } from "../../company-forms/lifecyclePolicy";
import { copyApplicability, validateApplicabilityRelease } from "./applicabilityService";
import { validatePersistedCompanyFormStructure } from "./formStructureService";
import { enrichCompanyVersions, recordReleaseChanges } from "./versionChanges";
import { supportsInitialStandardDraft } from "../../../../shared/v2/forms-engine/initialStandardDraft";
import { admFormVersionsV2, admRankGroupsV2 } from "../../../../shared/v2/admin/schema";
import { isLegacyJsonDraftSource } from "./legacyStandardDraft";
import { isLegacyStandardCategory } from "../../../../shared/v2/forms-engine/legacyStandardConfiguration";
import { releasedStandardStructureError } from "./releasedStandardStructure";

const formsRepo = new FormsRepository();
const formVersionsRepo = new FormVersionsRepository();
const rankGroupsRepo = new RankGroupsRepository();

export class CompanyFormArchivedError extends Error {
  readonly statusCode = 409;
  constructor(name: string) {
    super(`Company Form "${name}" is archived and is read-only.`);
    this.name = "CompanyFormArchivedError";
  }
}

export class CompanyFormNameConflictError extends Error {
  readonly statusCode = 409;
  constructor(name: string) {
    super(`A Company Form named "${name}" already exists. Rename the existing form or archive it before reusing this name.`);
    this.name = "CompanyFormNameConflictError";
  }
}

export class FormStageValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "FormStageValidationError";
  }
}

type SubjectStage = {
  subjectType: string;
  stageKey: string;
  label: string;
  sortOrder: number;
};

async function getDeclaredStages(subjectType: string | null | undefined, executor: any = getDb()): Promise<SubjectStage[]> {
  if (!subjectType) return [];
  return executor
    .select({
      subjectType: frmSubjectStages.subjectType,
      stageKey: frmSubjectStages.stageKey,
      label: frmSubjectStages.label,
      sortOrder: frmSubjectStages.sortOrder,
    })
    .from(frmSubjectStages)
    .where(eq(frmSubjectStages.subjectType, subjectType))
    .orderBy(asc(frmSubjectStages.sortOrder), asc(frmSubjectStages.stageKey));
}

function assertNoClientStageSubjectType(data: Record<string, unknown>) {
  if (Object.prototype.hasOwnProperty.call(data, "stageSubjectType")) {
    throw new FormStageValidationError("Stage subject type is managed by the server and cannot be supplied.");
  }
}

function assertImmutableVersionOwnership(data: Record<string, unknown>) {
  assertNoClientStageSubjectType(data);
  for (const field of ["formId", "fvUuid", "rankGroupId", "status", "releasedAt",
    "applicability", "policy", "changeSummary", "effectiveFrom", "contentChanged", "applicabilityChanged"]) {
    if (Object.prototype.hasOwnProperty.call(data, field)) {
      throw new FormStageValidationError(`${field} is immutable and cannot be changed through version update.`);
    }
  }
}

async function persistableStageKey(
  form: AdmFormV2,
  stageKey: string | null | undefined,
  executor: any,
): Promise<{ stageKey: string | null; stageSubjectType: string | null }> {
  if (form.category !== "dynamic") {
    if (stageKey != null) throw new FormStageValidationError("Standard forms cannot be assigned a subject stage.");
    return { stageKey: null, stageSubjectType: null };
  }
  const stages = await getDeclaredStages(form.subjectType, executor);
  if (stageKey == null) return { stageKey: null, stageSubjectType: form.subjectType ?? null };
  if (stages.length === 0) {
    throw new FormStageValidationError("This Company Form does not declare subject stages.");
  }
  if (!stages.some((stage) => stage.stageKey === stageKey)) {
    throw new FormStageValidationError("Select a valid stage for this Company Form.");
  }
  return { stageKey, stageSubjectType: form.subjectType ?? null };
}

async function lockWritableForm(tx: any, formId: number) {
  const form = await formsRepo.lockById(formId, tx);
  if (!form) throw new Error(`Form not found: ${formId}`);
  if (form.category === "dynamic" && form.archivedAt) throw new CompanyFormArchivedError(form.name);
  return form;
}

async function lockWritableVersion(tx: any, versionId: number) {
  const initial = await formVersionsRepo.findById(versionId, tx);
  if (!initial) throw new Error(`Form version not found: ${versionId}`);
  const form = await lockWritableForm(tx, initial.formId);
  await tx.execute(sql`SELECT id FROM adm_form_versions_v2 WHERE id = ${versionId} FOR UPDATE`);
  const version = await formVersionsRepo.findById(versionId, tx);
  if (!version) throw new Error(`Form version not found: ${versionId}`);
  return { form, version };
}

// DD-MMM-YYYY (e.g. 07-May-2026). Reject anything that isn't a real calendar date.
const VERSION_DATE_RE = /^(\d{2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{4})$/;
function isValidVersionDate(value: string | null | undefined): value is string {
  if (!value || typeof value !== "string") return false;
  const m = VERSION_DATE_RE.exec(value);
  if (!m) return false;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const day = parseInt(m[1], 10);
  const monthIdx = months.indexOf(m[2]);
  const year = parseInt(m[3], 10);
  const d = new Date(Date.UTC(year, monthIdx, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === monthIdx && d.getUTCDate() === day;
}

export const formsService = {
  async getAll(includeArchivedCompanyForms = true): Promise<AdmFormV2[]> {
    return formsRepo.findAll(includeArchivedCompanyForms);
  },

  async getById(id: number): Promise<AdmFormV2> {
    const form = await formsRepo.findById(id);
    if (!form) throw new Error(`Form not found: ${id}`);
    return form;
  },

  async getByUuid(formUuid: string): Promise<AdmFormV2> {
    const form = await formsRepo.findByUuid(formUuid);
    if (!form) throw new Error(`Form not found: ${formUuid}`);
    return form;
  },

  async getSubjectStagesByFormId(id: number): Promise<SubjectStage[]> {
    const form = await formsRepo.findById(id);
    if (!form) throw new Error(`Form not found: ${id}`);
    if (form.category !== "dynamic") return [];
    return getDeclaredStages(form.subjectType);
  },

  async getPartsByFormId(id: number, versionUuid?: string) {
    const form = await formsRepo.findById(id);
    if (!form) throw new Error(`Form not found: ${id}`);
    if (versionUuid) {
      const version = await formVersionsRepo.findByUuid(versionUuid);
      if (!version || version.formId !== form.id) throw new Error(`Form version not found for form: ${versionUuid}`);
    }
    return getDb()
      .select({
        formPartUuid: frmFormParts.formPartUuid,
        formUuid: frmFormParts.formUuid,
        formVersionUuid: frmFormParts.formVersionUuid,
        partCode: frmFormParts.partCode,
        partTitle: frmFormParts.partTitle,
        partType: frmFormParts.partType,
        isOfficeOnly: frmFormParts.isOfficeOnly,
      })
      .from(frmFormParts)
      .where(and(
        eq(frmFormParts.formUuid, form.formUuid),
        versionUuid ? eq(frmFormParts.formVersionUuid, versionUuid) : isNull(frmFormParts.formVersionUuid),
        eq(frmFormParts.isDeleted, false),
      ))
      .orderBy(asc(frmFormParts.sortOrder), asc(frmFormParts.id));
  },

  async create(data: { name: string; description?: string | null; auditUserUuid?: string | null }): Promise<CreateCompanyFormV2Response> {
    const normalizedName = data.name.trim();
    if (!normalizedName) throw new Error("Company Form name is required");
    const duplicate = await formsRepo.findActiveDynamicNameConflict(normalizedName);
    if (duplicate) throw new CompanyFormNameConflictError(duplicate.name);

    const now = new Date();
    const date = `${String(now.getDate()).padStart(2, "0")}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()]}-${now.getFullYear()}`;
    try {
      return await getDb().transaction(async (tx: any) => {
        const form = await formsRepo.create(applyAuditUser({
          name: normalizedName,
          description: data.description ?? null,
          category: "dynamic",
          subjectType: "crew_assignment",
          rankGroup: "",
          versionNo: "01",
          versionDate: date,
          configuration: null,
          sharedConfig: null,
          isLockForm: true,
          auditUserUuid: data.auditUserUuid ?? null,
        } as Omit<InsertAdmFormV2, "formUuid">, true), tx);
        const version = await formVersionsRepo.create(applyAuditUser({
          formId: form.id,
          rankGroupId: null,
          versionNo: "01",
          versionDate: date,
          status: "draft",
          configuration: null,
          sharedConfig: null,
          releasedAt: null,
          auditUserUuid: data.auditUserUuid ?? null,
        }, true), tx);
        // GenericFormEditor requires a version-owned part before it can load
        // the initial draft. Keep this in the same transaction as both rows.
        await tx.insert(frmFormParts).values({
          formPartUuid: uuidv4(),
          formUuid: form.formUuid,
          formVersionUuid: version.fvUuid,
          partCode: "MAIN",
          partTitle: "Main Form",
          partType: "configurable",
          isOfficeOnly: false,
          sortOrder: 0,
          isDeleted: false,
          isSync: false,
        });
        return { form, version };
      });
    } catch (error: any) {
      if (error?.code === "23505" || error?.constraint === "uq_adm_forms_v2_active_dynamic_name") {
        const collision = await formsRepo.findActiveDynamicNameConflict(normalizedName);
        throw new CompanyFormNameConflictError(collision?.name ?? normalizedName);
      }
      throw error;
    }
  },

  async updateById(id: number, data: Partial<InsertAdmFormV2>): Promise<AdmFormV2> {
    if (data.name !== undefined) data = { ...data, name: data.name.trim() };
    let form: AdmFormV2 | undefined;
    try {
      form = await getDb().transaction(async (tx: any) => {
        const existing = await lockWritableForm(tx, id);
        if (data.subjectType !== undefined && data.subjectType !== existing.subjectType) {
          const error: any = new Error("Form subject cannot be changed");
          error.statusCode = 409;
          throw error;
        }
        if (existing.category === "dynamic" && data.name !== undefined) {
          const conflict = await formsRepo.findActiveDynamicNameConflict(data.name, id, tx);
          if (conflict) throw new CompanyFormNameConflictError(conflict.name);
        }
        const updated = await formsRepo.updateById(id, applyAuditUser(data), tx);
        if (!updated) throw new Error(`Form not found: ${id}`);
        return updated;
      });
    } catch (error: any) {
      if (error?.code === "23505") {
        const conflict = data.name ? await formsRepo.findActiveDynamicNameConflict(data.name, id) : undefined;
        if (conflict) throw new CompanyFormNameConflictError(conflict.name);
      }
      throw error;
    }
    if (!form) throw new Error(`Form not found: ${id}`);
    return form;
  },

  async update(formUuid: string, data: Partial<InsertAdmFormV2>): Promise<AdmFormV2> {
    if (data.name !== undefined) data = { ...data, name: data.name.trim() };
    const existing = await formsRepo.findByUuid(formUuid);
    if (!existing) throw new Error(`Form not found: ${formUuid}`);
    let form: AdmFormV2 | undefined;
    try {
      form = await getDb().transaction(async (tx: any) => {
        const locked = await lockWritableForm(tx, existing.id);
        if (locked.category === "dynamic" && data.name !== undefined) {
          const conflict = await formsRepo.findActiveDynamicNameConflict(data.name, existing.id, tx);
          if (conflict) throw new CompanyFormNameConflictError(conflict.name);
        }
        const updated = await formsRepo.update(formUuid, applyAuditUser(data), tx);
        if (!updated) throw new Error(`Form not found: ${formUuid}`);
        return updated;
      });
    } catch (error: any) {
      if (error?.code === "23505") {
        const conflict = data.name ? await formsRepo.findActiveDynamicNameConflict(data.name, existing.id) : undefined;
        if (conflict) throw new CompanyFormNameConflictError(conflict.name);
      }
      throw error;
    }
    if (!form) throw new Error(`Form not found: ${formUuid}`);
    return form;
  },

  async deleteById(id: number): Promise<boolean> {
    return getDb().transaction(async (tx: any) => {
      await lockWritableForm(tx, id);
      return formsRepo.softDeleteById(id, tx);
    });
  },

  async delete(formUuid: string): Promise<boolean> {
    const form = await formsRepo.findByUuid(formUuid);
    if (!form) return false;
    return getDb().transaction(async (tx: any) => {
      await lockWritableForm(tx, form.id);
      return formsRepo.softDelete(formUuid, tx);
    });
  },

  async archiveById(id: number, auditUserUuid: string | null = null): Promise<void> {
    const form = await formsRepo.findById(id);
    if (!form) throw new Error(`Form not found: ${id}`);
    if (form.category !== "dynamic") throw new Error("Only Company Forms can be archived at the form level.");
    if (form.archivedAt) return;
    const archived = await formsRepo.archiveDynamicById(id, auditUserUuid);
    if (!archived) {
      const current = await formsRepo.findById(id);
      if (!current) throw new Error(`Form not found: ${id}`);
      if (current.category !== "dynamic" || !current.archivedAt) throw new Error("Failed to archive Company Form");
    }
  },

  async getFormForRank(rankLabel: string, category?: string): Promise<any> {
    const allForms = await formsRepo.findAll();
    const candidateForms = allForms.filter(f => {
      if (category && f.category !== category) return false;
      return true;
    });
    if (candidateForms.length === 0) return null;

    let matchedForm: typeof candidateForms[number] | null = null;
    let rankGroupConfig: any = null;
    let rankGroupName: string | null = null;
    let matchedReleasedVersion: { id: number; fvUuid: string } | null = null;

    // Rank ID conversion: compare Rank Master codes (names only for names without a code).
    const [literal, baseRank] = await resolveRankEntries([rankLabel, getBaseRank(rankLabel)]);

    // Two-pass match: literal (case-insensitive exact) wins over base-rank
    // fallback. This preserves Task #362 precedence — admins who explicitly
    // listed a suffixed rank like "AB_3" keep their mapping even if another
    // active group covers the base "AB".
    type MatchPass = { label: string; predicate: (ranks: RankListEntry[]) => boolean };
    const passes: MatchPass[] = [
      { label: 'literal', predicate: (ranks) => ranks.some(r => sameRank(r, literal, true)) },
    ];
    if (baseRank.text && baseRank.text.toLowerCase() !== literal.text.toLowerCase()) {
      passes.push({ label: 'base', predicate: (ranks) => ranks.some(r => sameRank(r, baseRank, true)) });
    }

    passLoop:
    for (const pass of passes) {
      for (const form of candidateForms) {
        const activeRankGroups = await rankGroupsRepo.findByFormId(form.id, false);

        const matchingGroups: Array<{ id: number; name: string; configuration: string | null; rgUuid: string }> = [];
        for (const rg of activeRankGroups) {
          try {
            const ranks = JSON.parse(rg.ranks);
            if (!Array.isArray(ranks)) continue;
            if (pass.predicate(rankListEntries(ranks, rg.rankCodes))) {
              matchingGroups.push({ id: rg.id, name: rg.name, configuration: rg.configuration, rgUuid: rg.rgUuid });
            }
          } catch (e) {}
        }

        if (matchingGroups.length === 0) continue;

        matchedForm = form;

        if (matchingGroups.length > 1) {
          console.warn(`⚠️ [V2 getFormForRank] Rank "${rankLabel}" (${pass.label} match) found in ${matchingGroups.length} ACTIVE rank groups under form "${form.name}" (id:${form.id}): ${matchingGroups.map(g => `"${g.name}" (id:${g.id}, hasConfig:${!!g.configuration})`).join(', ')}`);
        }

        let selectedGroup: typeof matchingGroups[number] | null = null;
        let latestReleasedVersion: Awaited<ReturnType<typeof formVersionsRepo.findLatestReleasedByRankGroupId>> | null = null;

        const sortedGroups = matchingGroups.sort((a, b) => a.id - b.id);

        for (const group of sortedGroups) {
          const releasedVersion = await formVersionsRepo.findLatestReleasedByRankGroupId(group.id);
          // Briefing/Interview render version-owned structure. A NULL legacy
          // JSON column is not evidence that their released version is absent.
          // Keep Appraisal/Promotion and all other JSON consumers unchanged.
          if ((form.category === "briefing" || form.category === "interview") && releasedVersion) {
            const structureError = releasedVersion.formId !== form.id || releasedVersion.rankGroupId !== group.id
              ? "The released form's structure has an incorrect form or rank-group owner. Ask an administrator to review the released version."
              : await releasedStandardStructureError(form.formUuid, releasedVersion.fvUuid);
            return {
              ...form,
              rankGroupName: group.name,
              rankGroupConfig: null,
              formVersionId: structureError ? null : releasedVersion.id,
              formVersionUuid: structureError ? null : releasedVersion.fvUuid,
              noReleasedVersion: !!structureError,
              ...(structureError ? { structureError, noReleasedVersionReason: structureError } : {}),
            };
          }
          if (releasedVersion?.configuration) {
            selectedGroup = group;
            latestReleasedVersion = releasedVersion;
            break;
          }
        }

        if (!selectedGroup) {
          const groupsWithConfig = sortedGroups.filter(g => g.configuration);
          selectedGroup = groupsWithConfig.length > 0 ? groupsWithConfig[0] : sortedGroups[0];
        }

        rankGroupName = selectedGroup.name;

        if (latestReleasedVersion?.configuration) {
          try {
            rankGroupConfig = typeof latestReleasedVersion.configuration === 'string'
              ? JSON.parse(latestReleasedVersion.configuration)
              : latestReleasedVersion.configuration;
            matchedReleasedVersion = { id: latestReleasedVersion.id, fvUuid: latestReleasedVersion.fvUuid };
            console.log(`✅ [V2 getFormForRank] Using latest released version ${latestReleasedVersion.versionNo} config for rank group "${selectedGroup.name}" (id:${selectedGroup.id}), form "${form.name}" (id:${form.id}), rank "${rankLabel}" (${pass.label} match)`);
          } catch (e) {
            console.warn(`⚠️ [V2 getFormForRank] Failed to parse version config, falling back to rank group config:`, e);
          }
        }

        if (!rankGroupConfig) {
          console.warn(`🚫 [V2 getFormForRank] No released form version for rank group "${selectedGroup.name}" (id:${selectedGroup.id}), form "${form.name}" (id:${form.id}), rank "${rankLabel}". Appraisal start blocked until a version is released.`);
        }

        break passLoop;
      }
    }

    if (!matchedForm) {
      console.log(`ℹ️ [V2 getFormForRank] No active rank groups found for rank "${rankLabel}" across ${candidateForms.length} form(s)`);
      // An unrelated form in the category is not a resolution for this rank.
      // The HTTP controller turns null into a clear 404 for API consumers.
      return null;
    }

    if (!rankGroupConfig) {
      return {
        ...matchedForm,
        rankGroupName,
        rankGroupConfig: null,
        formVersionId: null,
        formVersionUuid: null,
        noReleasedVersion: true,
        noReleasedVersionReason: `No released form version exists for rank group "${rankGroupName}". Release a draft before starting an appraisal.`,
      };
    }

    return {
      ...matchedForm,
      rankGroupName,
      rankGroupConfig,
      formVersionId: matchedReleasedVersion?.id ?? null,
      formVersionUuid: matchedReleasedVersion?.fvUuid ?? null,
      noReleasedVersion: false,
    };
  },

  async getVersionConfiguration(versionId: number): Promise<{ rankGroupName: string | null; rankGroupConfig: any | null; formVersionId: number; formVersionUuid: string; isLockForm: boolean }> {
    // Include soft-deleted versions: appraisals pinned to a version that was
    // later deleted in the Form Editor must still resolve their frozen config.
    const version = await formVersionsRepo.findByIdIncludingDeleted(versionId);
    if (!version) throw new Error(`Form version not found: ${versionId}`);
    let rankGroupName: string | null = null;
    if (version.rankGroupId != null) {
      const rg = await rankGroupsRepo.findById(version.rankGroupId);
      rankGroupName = rg?.name ?? null;
    }
    let rankGroupConfig: any = null;
    if (version.configuration) {
      try {
        rankGroupConfig = typeof version.configuration === "string"
          ? JSON.parse(version.configuration)
          : version.configuration;
      } catch (e) {
        console.warn(`⚠️ [V2 getVersionConfiguration] Failed to parse configuration for version id ${versionId}:`, e);
      }
    }
    // Surface the parent form's lock-form flag so the editor can render the
    // correct lock/disabled UI for pinned (existing) appraisals.
    let isLockForm = false;
    try {
      const parent = await formsRepo.findById(version.formId);
      isLockForm = !!(parent as any)?.isLockForm;
    } catch {
      isLockForm = false;
    }
    return {
      rankGroupName,
      rankGroupConfig,
      formVersionId: version.id,
      formVersionUuid: version.fvUuid,
      isLockForm,
    };
  },

  async cleanupDuplicates(): Promise<{ message: string; kept?: number; deletedCount?: number; totalOriginal?: number }> {
    const allForms = await formsRepo.findAll();
    const duplicates = allForms.filter(f => f.name === "Crew Appraisal Form");
    if (duplicates.length <= 1) {
      return { message: "No duplicates found" };
    }
    const formToKeep = duplicates.reduce((prev, curr) => prev.id < curr.id ? prev : curr);
    let deletedCount = 0;
    for (const form of duplicates) {
      if (form.id !== formToKeep.id) {
        const success = await formsRepo.softDeleteById(form.id);
        if (success) deletedCount++;
      }
    }
    return { message: "Cleanup completed", kept: formToKeep.id, deletedCount, totalOriginal: duplicates.length };
  },

  async getVersionsByFormId(formId: number, rankGroupId?: number): Promise<AdmFormVersionV2[]> {
    const form = await formsRepo.findById(formId);
    if (!form) throw new Error(`Form not found: ${formId}`);
    if (form.category === "dynamic") {
      if (rankGroupId !== undefined) throw new Error("Company Forms do not use rank groups.");
      return enrichCompanyVersions(await formVersionsRepo.findByFormId(form.id, null));
    }
    return formVersionsRepo.findByFormId(form.id, rankGroupId);
  },

  async getVersions(formUuid: string, rankGroupId?: number): Promise<AdmFormVersionV2[]> {
    const form = await formsRepo.findByUuid(formUuid);
    if (!form) throw new Error(`Form not found: ${formUuid}`);
    if (form.category === "dynamic") {
      if (rankGroupId !== undefined) throw new Error("Company Forms do not use rank groups.");
      return enrichCompanyVersions(await formVersionsRepo.findByFormId(form.id, null));
    }
    return formVersionsRepo.findByFormId(form.id, rankGroupId);
  },

  // Separate from normal creation: opening an editor must never overwrite a draft.
  async ensureInitialStandardDraft(formId: number, rankGroupId: number, auditUserUuid: string | null = null): Promise<AdmFormVersionV2> {
    return getDb().transaction(async (tx: any) => {
      const form = await lockWritableForm(tx, formId);
      if (!supportsInitialStandardDraft(form.category)) {
        throw new FormStageValidationError("Initial configuration is not supported for this form type.");
      }
      if (form.archivedAt) throw new FormStageValidationError("This form is archived and cannot be configured.");
      const [group] = await tx.select().from(admRankGroupsV2).where(and(
        eq(admRankGroupsV2.id, rankGroupId), eq(admRankGroupsV2.formId, form.id),
        eq(admRankGroupsV2.isDeleted, false),
      )).for("update");
      if (!group || group.archivedAt) throw new FormStageValidationError("Select an active rank group belonging to this form.");
      // Include deleted history: initialization must not recycle historical numbers.
      const history: AdmFormVersionV2[] = await tx.select().from(admFormVersionsV2).where(and(
        eq(admFormVersionsV2.formId, form.id), eq(admFormVersionsV2.rankGroupId, rankGroupId),
      ));
      const active = history.filter(v => !v.isDeleted);
      const drafts = active.filter(v => v.status === "draft");
      if (drafts.length > 1) throw new FormStageValidationError("Multiple drafts exist. Review the form versions before continuing.");
      if (drafts[0]) return drafts[0];
      const latest = [...active].sort((a, b) => Number(b.versionNo) - Number(a.versionNo))[0];
      if (latest) return latest; // Another editor may already have released the initial draft.
      if (history.length) throw new FormStageValidationError("This rank group has archived version history. Review its versions before creating another draft.");
      const versionDate = new Date().toLocaleDateString("en-GB", {
        day: "2-digit", month: "short", year: "numeric",
      }).replace(/ /g, "-");
      const created = await formVersionsRepo.create(applyAuditUser({
        formId: form.id, rankGroupId, versionNo: "01", versionDate, status: "draft",
        configuration: group.configuration ?? null, releasedAt: null, auditUserUuid,
      }, true), tx);
      await formStructureRepository.initializePartsFromTemplates(form.formUuid, created.fvUuid, tx);
      const parts = await tx.select().from(frmFormParts).where(and(
        eq(frmFormParts.formVersionUuid, created.fvUuid), eq(frmFormParts.isDeleted, false),
      ));
      if (!parts.some((part: typeof frmFormParts.$inferSelect) => part.partType === "configurable")) {
        // Only a fresh target draft may get this minimal part; templates/history stay untouched.
        await tx.insert(frmFormParts).values({
          formPartUuid: uuidv4(), formUuid: form.formUuid, formVersionUuid: created.fvUuid,
          partCode: "MAIN", partTitle: "Form Configuration", partType: "configurable",
          isOfficeOnly: false, sortOrder: parts.length ? Math.max(...parts.map((p: any) => p.sortOrder)) + 1 : 0,
          isDeleted: false, isSync: false,
        });
      }
      return created;
    });
  },

  async createVersionByFormId(formId: number, data: Omit<InsertAdmFormVersionV2, "fvUuid" | "formId">,
    entry?: { draftIntent?: "open"; sourceVersionId?: number }): Promise<AdmFormVersionV2> {
    return getDb().transaction(async (tx: any) => {
      assertNoClientStageSubjectType(data as Record<string, unknown>);
      const form = await lockWritableForm(tx, formId);
      const isCompanyForm = form.category === "dynamic";
      const legacyStandard = isLegacyStandardCategory(form.category);
      if (entry?.draftIntent && !legacyStandard) {
        throw new FormStageValidationError("This draft entry operation is available only for Appraisal and Promotion.");
      }
      if (isCompanyForm && data.rankGroupId != null) {
        throw new Error("Company Forms cannot have rank-grouped versions.");
      }
      if (!isCompanyForm && !data.rankGroupId) {
        throw new Error("rankGroupId is required to create a version. Please select a rank group first.");
      }
      if (entry?.draftIntent !== "open") validateStoredEffectivenessConfiguration(data.configuration);
      const rankGroupId = isCompanyForm ? null : data.rankGroupId!;
      if (legacyStandard) {
        await tx.execute(sql`SELECT id FROM adm_rank_groups_v2 WHERE id = ${rankGroupId} FOR UPDATE`);
        const group = await rankGroupsRepo.findById(rankGroupId!, tx);
        if (!group || group.formId !== form.id || group.archivedAt) {
          throw new FormStageValidationError("Select an active rank group belonging to this form.");
        }
      }
      const stageWasSupplied = Object.prototype.hasOwnProperty.call(data, "stageKey");
      const requestedStage = stageWasSupplied ? (data as any).stageKey as string | null : undefined;
      const stagePatch = stageWasSupplied
        ? await persistableStageKey(form, requestedStage, tx)
        : null;
      const auditUserUuid = (data as any).auditUserUuid ?? null;
      const today = new Date();
      const todayStr = today.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).replace(/ /g, "-");
      const pickedVersionDate = isValidVersionDate(data.versionDate) ? data.versionDate! : todayStr;

      const existingDraft = isCompanyForm
        ? await formVersionsRepo.findDraftByFormId(form.id, tx)
        : await formVersionsRepo.findDraftByRankGroupId(rankGroupId!, tx);
      if (existingDraft) {
        if (legacyStandard && existingDraft.formId !== form.id) {
          throw new FormStageValidationError("The draft does not belong to this form.");
        }
        // Entry/retry is a resume, never an implicit overwrite of saved edits.
        if (entry?.draftIntent === "open") return existingDraft;
        validateStoredEffectivenessConfiguration(data.configuration);
        const updated = await formVersionsRepo.updateById(
          existingDraft.id,
          applyAuditUser({
            configuration: legacyStandard && data.configuration === undefined ? existingDraft.configuration : data.configuration ?? null,
            sharedConfig: legacyStandard && data.sharedConfig === undefined ? existingDraft.sharedConfig : data.sharedConfig ?? null,
            versionDate: pickedVersionDate,
            ...(stagePatch ?? {}),
            auditUserUuid,
          }),
          tx,
        );
        if (!updated) throw new Error(`Form version not found: ${existingDraft.id}`);
        return updated;
      }
      const rgVersions = await formVersionsRepo.findByFormId(form.id, rankGroupId, tx);
      const maxVersionNo = rgVersions.reduce((max, v) => {
        const vNo = parseInt(v.versionNo, 10);
        return isNaN(vNo) ? max : Math.max(max, vNo);
      }, 0);
      const nextVersionNo = String(maxVersionNo + 1).padStart(2, "0");
      let sourceVersion = isCompanyForm
        ? await formVersionsRepo.findLatestReleasedByFormId(form.id, tx)
        : await formVersionsRepo.findLatestReleasedByRankGroupId(rankGroupId!, tx);
      if (entry?.draftIntent === "open" && entry.sourceVersionId !== undefined) {
        const selected = await formVersionsRepo.findById(entry.sourceVersionId, tx);
        if (!selected || selected.formId !== form.id || selected.rankGroupId !== rankGroupId || selected.status !== "released") {
          throw new FormStageValidationError("The selected released version is no longer available in this rank group.");
        }
        sourceVersion = selected;
      }
      const openingSource = entry?.draftIntent === "open" ? sourceVersion : undefined;
      const configuration = openingSource ? openingSource.configuration
        : data.configuration === undefined && legacyStandard ? sourceVersion?.configuration ?? null : data.configuration ?? null;
      const sharedConfig = openingSource ? openingSource.sharedConfig
        : data.sharedConfig === undefined && legacyStandard ? sourceVersion?.sharedConfig ?? null : data.sharedConfig ?? null;
      validateStoredEffectivenessConfiguration(configuration);
      const created = await formVersionsRepo.create(applyAuditUser({
        configuration,
        sharedConfig,
        rankGroupId,
        formId: form.id,
        versionNo: nextVersionNo,
        versionDate: pickedVersionDate,
        status: "draft",
        stageKey: stagePatch?.stageKey ?? null,
        stageSubjectType: stagePatch?.stageSubjectType ?? (isCompanyForm ? form.subjectType ?? null : null),
        releasedAt: null,
        auditUserUuid,
      } as any, true), tx);
      if (sourceVersion?.fvUuid) {
        if (!await isLegacyJsonDraftSource(form, sourceVersion, created, tx)) {
          try {
            await copyFormVersionStructure(sourceVersion.fvUuid, created.fvUuid, tx);
          } catch (error: any) {
            if (legacyStandard && error?.message?.includes("no version-owned parts")) {
              console.error("Standard form draft source failed structure validation", {
                formId: form.id, sourceVersionId: sourceVersion.id, reason: error.message,
              });
              throw Object.assign(new Error("This source version cannot safely create a draft. Refresh and try another released version, or ask an administrator to check its configuration."), { statusCode: 409 });
            }
            throw error;
          }
        }
        if (isCompanyForm) await copyApplicability(sourceVersion.fvUuid, created.fvUuid, tx);
      } else {
        await formStructureRepository.initializePartsFromTemplates(form.formUuid, created.fvUuid, tx);
      }
      return created;
    });
  },

  async createVersion(formUuid: string, data: Omit<InsertAdmFormVersionV2, "fvUuid" | "formId">): Promise<AdmFormVersionV2> {
    const form = await formsRepo.findByUuid(formUuid);
    if (!form) throw new Error(`Form not found: ${formUuid}`);
    return this.createVersionByFormId(form.id, data);
  },

  async getVersionById(id: number): Promise<AdmFormVersionV2> {
    const version = await formVersionsRepo.findById(id);
    if (!version) throw new Error(`Form version not found: ${id}`);
    return version;
  },

  async updateVersionById(id: number, data: Partial<InsertAdmFormVersionV2>): Promise<AdmFormVersionV2> {
    return getDb().transaction(async (tx: any) => {
      assertImmutableVersionOwnership(data as Record<string, unknown>);
      const { form, version: existing } = await lockWritableVersion(tx, id);
      validateStoredEffectivenessConfiguration(
        data.configuration !== undefined ? data.configuration : existing.configuration,
      );
      const update: Record<string, unknown> = { ...data };
      if (Object.prototype.hasOwnProperty.call(data, "stageKey")) {
        if (existing.status !== "draft") {
          throw new FormStageValidationError("A released version's stage is immutable.");
        }
        Object.assign(update, await persistableStageKey(form, (data as any).stageKey, tx));
      }
      const version = await formVersionsRepo.updateById(id, applyAuditUser(update as Partial<InsertAdmFormVersionV2>), tx);
      if (!version) throw new Error(`Form version not found: ${id}`);
      return version;
    });
  },

  async releaseVersionById(id: number, auditUserUuid: string | null = null): Promise<AdmFormVersionV2> {
    return getDb().transaction(async (tx: any) => {
      const { form, version: existing } = await lockWritableVersion(tx, id);
      if (existing.status !== "draft") throw new Error("Only draft versions can be released.");
      validateStoredEffectivenessConfiguration(existing.configuration);
      if (form.category === "dynamic") {
        await validatePersistedCompanyFormStructure(existing.fvUuid, form.subjectType, tx);
        await validateApplicabilityRelease(existing.fvUuid, tx);
      }
      const stages = form.category === "dynamic" ? await getDeclaredStages(form.subjectType, tx) : [];
      if (stages.length > 0 && (!existing.stageKey || !stages.some((stage) => stage.stageKey === existing.stageKey))) {
        throw new FormStageValidationError("Select a subject stage before releasing this Company Form version.");
      }
      if (stages.length === 0 && existing.stageKey != null) {
        throw new FormStageValidationError("This form does not declare subject stages; clear the stage before releasing.");
      }
      if (form.category === "dynamic") {
        const lifecycleErrors = await validatePersistedCompanyFormLifecycle(tx, existing.fvUuid);
        if (lifecycleErrors.length > 0) {
          throw new FormStageValidationError(lifecycleErrors.join(" "));
        }
      }
      const now = new Date();
      const todayStr = now.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).replace(/ /g, "-");
      const versionDate = isValidVersionDate(existing.versionDate) ? existing.versionDate! : todayStr;
      if (form.category === "dynamic") {
        const previous = await formVersionsRepo.findLatestReleasedByFormId(form.id, tx);
        await recordReleaseChanges(existing.fvUuid, previous?.fvUuid ?? null, auditUserUuid, tx);
      }
      const version = await formVersionsRepo.updateById(id, applyAuditUser({
        status: "released",
        versionDate,
        releasedAt: now,
        stageSubjectType: form.category === "dynamic" ? form.subjectType : null,
        auditUserUuid,
      }), tx);
      if (!version) throw new Error(`Form version not found: ${id}`);
      const allVersions = await formVersionsRepo.findByFormId(
        version.formId, form.category === "dynamic" ? null : undefined, tx,
      );
      const released = allVersions.filter(v => v.status === "released");
      if (released.length > 0) {
        const latest = released.reduce((max, v) => {
          const vNo = parseInt(v.versionNo, 10);
          const maxNo = parseInt(max.versionNo, 10);
          if (isNaN(vNo)) return max;
          if (isNaN(maxNo)) return v;
          return vNo > maxNo ? v : max;
        }, released[0]);
        await formsRepo.updateById(version.formId, {
          versionNo: latest.versionNo,
          versionDate: latest.versionDate,
        }, tx);
      }
      return version;
    });
  },

  async deleteVersionById(id: number): Promise<boolean> {
    return getDb().transaction(async (tx: any) => {
      await lockWritableVersion(tx, id);
      return formVersionsRepo.softDeleteById(id, tx);
    });
  },
};
