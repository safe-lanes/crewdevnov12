import { v4 as uuidv4 } from "uuid";
import { ZodError } from "zod";
import type { CrewPendingChange } from "../../../shared/v2/crew-app/schema";
import { CREW_SECTIONS, isCrewSection, type CrewSectionKey, type CrewSubmissionAction, type CrewSubmissionStatus } from "../../../shared/v2/crew-app/sections";
import type {
  ApproveSubmissionResult,
  CrewFieldValues,
  CrewSubmission,
  CrewSubmissionStoredFile,
  ListSubmissionsQuery,
  OfficeCrewSubmissionList,
  SubmitCrewChange,
} from "../../../shared/v2/crew-app/types";
import { AlertsRepository } from "../alerts/repositories/alertsRepository";
import { CrewMembersRepository } from "../crew-pool/repositories";
import { CrewMobileError, SubmissionFieldsError } from "../crew-mobile/errors";
import { getDb } from "../db";
import { withPromotionDb } from "../promotions/promotionDbScope";
import { AttachmentValidationError, fileStorageService } from "../shared/fileStorageService";
import { displayValue, isListValue, loadCrewLists, type CrewLists } from "./crewLists";
import { assertCrewPoolRules, attachFiles, findSavedRow, removeApproved, saveApproved } from "./crewSectionStore";
import { pendingChangesRepository, type Reviewer } from "./pendingChangesRepository";
import { changedSince, pickPrevious, readChanges, toFormValues, type FieldErrors } from "./submissionValues";

const ALERT_TYPE = "crew_portal_submission";
const MAX_PENDING = 50;
const CREW_LIST_SIZE = 60;
const PAGE_SIZE = 50;

const membersRepository = new CrewMembersRepository();
const alertsRepository = new AlertsRepository();

const ALREADY_PENDING = "You already sent a change for this. Withdraw it first, or wait for the office to review it.";
const ALREADY_DECIDED = "This submission has already been reviewed or withdrawn.";

const parseValues = (json: string): CrewFieldValues => JSON.parse(json);
const parseFiles = (json: string): CrewSubmissionStoredFile[] => JSON.parse(json);

function sectionOf(value: string): CrewSectionKey {
  if (!isCrewSection(value)) throw new CrewMobileError(400, "unknown_section", "This part of your record cannot be changed from the app.");
  return value;
}

function isUniqueViolation(error: unknown): boolean {
  const codes = [error, (error as { cause?: unknown } | null)?.cause];
  return codes.some((item) => (item as { code?: unknown } | null)?.code === "23505");
}

/** Codes must come from the lists the app was given. */
function checkLists(section: CrewSectionKey, changes: CrewFieldValues, lists: CrewLists): FieldErrors {
  const errors: FieldErrors = {};
  for (const { name, label, list } of CREW_SECTIONS[section].fields) {
    const value = changes[name];
    if (list && value && !isListValue(lists, list, value)) errors[name] = `Choose ${label.toLowerCase()} from the list.`;
  }
  return errors;
}

async function crewPoolRuleErrors(section: CrewSectionKey, changes: CrewFieldValues, saved: object | undefined): Promise<FieldErrors> {
  try {
    await assertCrewPoolRules(section, changes, saved);
    return {};
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return Object.fromEntries(error.issues.map((issue) => [String(issue.path[0]), issue.message]));
  }
}

/** Which record a submission is about, e.g. "Passport" or "Anika Nair". */
function recordLabel(section: CrewSectionKey, values: CrewFieldValues, saved: object | undefined, lists: CrewLists): string | null {
  const row = new Map<string, unknown>(Object.entries(saved ?? {}));
  const value = (name: string) => values[name] ?? (row.get(name) ? String(row.get(name)) : null);
  const named = (savedName: string, codeName: string) => value(savedName) ?? displayValue(lists, section, codeName, value(codeName));
  switch (section) {
    case "children": return [value("firstName"), value("familyName")].filter(Boolean).join(" ") || null;
    case "documents": return named("documentName", "documentId");
    case "licenses": return named("certificateDocument", "licenseId");
    case "training": return named("trainingCourse", "courseId");
    case "visas": return [value("country"), value("visaType")].filter(Boolean).join(" · ") || null;
    case "education": return value("qualifications");
    default: return null;
  }
}

async function storeFiles(files: SubmitCrewChange["files"], pendingUuid: string): Promise<CrewSubmissionStoredFile[]> {
  const decoded = files.map(({ fileName, data }) => {
    const buffer = Buffer.from(data.replace(/^data:[^,]*,/, ""), "base64");
    return { fileName, buffer, fileType: fileStorageService.validateAttachmentBuffer(buffer) };
  });
  const stored: CrewSubmissionStoredFile[] = [];
  try {
    for (const { fileName, buffer, fileType } of decoded) {
      const filePath = await fileStorageService.writeAttachment(`crew-pool/portal-submissions/${pendingUuid}`, fileName, buffer);
      stored.push({ fileUuid: uuidv4(), fileName, filePath, fileType, fileSize: String(buffer.length) });
    }
    return stored;
  } catch (error) {
    await deleteFiles(stored);
    throw error;
  }
}

async function deleteFiles(files: CrewSubmissionStoredFile[]): Promise<void> {
  await Promise.all(files.map((file) => fileStorageService.deleteAttachment(file.filePath)));
}

/** Tells the office. A failed alert never loses the submission: it is already in the review list. */
async function raiseAlert(row: CrewPendingChange, crewName: string): Promise<void> {
  try {
    const policy = (await alertsRepository.getAlertPolicies()).find((item) => item.alertType === ALERT_TYPE);
    if (!policy?.enabled) return;
    const title = CREW_SECTIONS[sectionOf(row.section)].title;
    await alertsRepository.createAlertEvent({
      aeuuid: uuidv4(),
      policyUuid: policy.apuuid,
      alertType: ALERT_TYPE,
      priority: policy.priority,
      objectType: "crew_pending_change",
      objectId: row.pendingUuid,
      dedupeKey: `crew-portal-${row.pendingUuid}`,
      state: "pending",
      payload: JSON.stringify({
        alertMessage: `${crewName} sent a change to ${title} from the crew app. It is waiting for your approval.`,
        crewName,
        crewId: row.crewUuid,
        link: `/crew-pool?page=portal-submissions&pending=${row.pendingUuid}`,
      }),
      createdByUuid: row.crewUuid,
    });
  } catch (error) {
    console.error("[crew-app-review] Could not create the submission alert:", error);
  }
}

/** A saved submission with labels and names, as both the app and the office page show it. */
function present(row: CrewPendingChange, lists: CrewLists, current?: CrewFieldValues): CrewSubmission {
  const section = sectionOf(row.section);
  const values = parseValues(row.payload);
  const previous = parseValues(row.previousValues);
  const action = row.action as CrewSubmissionAction;
  const officeChanged = new Set(current ? changedSince(previous, current) : []);
  const show = (name: string, value: string | null | undefined) => displayValue(lists, section, name, value ?? null);

  const changes = CREW_SECTIONS[section].fields
    .filter(({ name }) => (action === "delete" ? previous[name] : name in values))
    .map(({ name, label }) => ({
      label,
      from: show(name, previous[name]),
      to: show(name, values[name]),
      ...(officeChanged.has(name) && { officeValue: { value: show(name, current?.[name]) } }),
    }));

  return {
    pendingUuid: row.pendingUuid,
    section,
    sectionTitle: CREW_SECTIONS[section].title,
    action,
    targetUuid: row.targetUuid,
    recordLabel: row.targetLabel,
    status: row.status as CrewSubmissionStatus,
    changes,
    // Files of a rejected submission are deleted.
    files: (row.status === "rejected" ? [] : parseFiles(row.stagedAttachments)).map(({ fileUuid, fileName, fileType }) => ({ fileUuid, fileName, fileType })),
    submittedAt: row.submittedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
  };
}

async function currentValues(row: CrewPendingChange): Promise<CrewFieldValues | undefined> {
  if (row.action === "create") return undefined;
  const section = sectionOf(row.section);
  const saved = await findSavedRow(section, row.crewUuid, row.targetUuid);
  // A record the office removed has nothing to compare with; approving it explains that.
  if (!saved && row.targetUuid) return undefined;
  return toFormValues(section, saved);
}

export const crewSubmissionService = {
  /** Saves a change for office approval. The crew tables are not touched. */
  async submit(empNo: string, input: SubmitCrewChange): Promise<CrewSubmission> {
    const crew = await membersRepository.findByEmpNo(empNo);
    if (!crew) throw new CrewMobileError(404, "crew_not_found", "No crew record is linked to this login.");
    const { crewUuid } = crew;
    const lists = await loadCrewLists();

    const repeated = await pendingChangesRepository.findByOperation(crewUuid, input.operationUuid);
    if (repeated) return present(repeated, lists);

    const section = sectionOf(input.section);
    const definition = CREW_SECTIONS[section];
    const { action } = input;
    if (!definition.actions.includes(action)) {
      throw new CrewMobileError(400, "not_allowed", `This cannot be done from the app for ${definition.title}.`);
    }
    if (input.files.length && (!definition.allowFiles || action === "delete")) {
      throw new CrewMobileError(400, "files_not_allowed", `Files cannot be added to ${definition.title}.`);
    }
    if ((await pendingChangesRepository.countPending(crewUuid)) >= MAX_PENDING) {
      throw new CrewMobileError(409, "too_many_pending", "Too many changes are waiting for the office. Please try again after they are reviewed.");
    }

    const creating = action === "create";
    const targetUuid = definition.kind === "many" && !creating ? input.targetUuid ?? null : null;
    const saved = creating ? undefined : await findSavedRow(section, crewUuid, targetUuid);
    if (definition.kind === "many" && !creating && !saved) {
      throw new CrewMobileError(404, "record_not_found", "This record no longer exists. Pull down to refresh.");
    }

    const current = toFormValues(section, saved);
    let changes: CrewFieldValues = {};
    if (action !== "delete") {
      const read = readChanges(section, input.values, current, creating);
      changes = read.changes;
      const errors = {
        ...(await crewPoolRuleErrors(section, changes, saved)),
        ...checkLists(section, changes, lists),
        ...read.errors,
      };
      if (Object.keys(errors).length) throw new SubmissionFieldsError(errors);
      if (!Object.keys(changes).length && !input.files.length) {
        throw new CrewMobileError(400, "no_changes", "Nothing has been changed.");
      }
    }

    const pendingUuid = uuidv4();
    let files: CrewSubmissionStoredFile[] = [];
    try {
      files = await storeFiles(input.files, pendingUuid);
      const row = await pendingChangesRepository.insert({
        pendingUuid,
        operationUuid: input.operationUuid,
        crewUuid,
        section,
        action,
        targetUuid,
        targetLabel: recordLabel(section, creating ? changes : {}, saved, lists),
        payload: JSON.stringify(changes),
        previousValues: JSON.stringify(action === "delete" ? current : pickPrevious(changes, current)),
        stagedAttachments: JSON.stringify(files),
        createdByUuid: crewUuid,
        updatedByUuid: crewUuid,
      });
      await raiseAlert(row, [crew.firstName, crew.familyName].filter(Boolean).join(" ") || crew.empNo);
      return present(row, lists);
    } catch (error) {
      await deleteFiles(files);
      if (error instanceof AttachmentValidationError) throw new CrewMobileError(400, "invalid_file", error.message);
      if (isUniqueViolation(error)) {
        const same = await pendingChangesRepository.findByOperation(crewUuid, input.operationUuid);
        if (same) return present(same, lists);
        throw new CrewMobileError(409, "already_pending", ALREADY_PENDING);
      }
      throw error;
    }
  },

  async listForCrew(crewUuid: string): Promise<CrewSubmission[]> {
    const rows = await pendingChangesRepository.listForCrew(crewUuid, CREW_LIST_SIZE);
    if (!rows.length) return [];
    const lists = await loadCrewLists();
    return rows.map((row) => present(row, lists));
  },

  async withdraw(empNo: string, pendingUuid: string): Promise<void> {
    const crew = await membersRepository.findByEmpNo(empNo);
    const row = await pendingChangesRepository.findByUuid(pendingUuid);
    if (!crew || !row || row.crewUuid !== crew.crewUuid) {
      throw new CrewMobileError(404, "submission_not_found", "This submission was not found.");
    }
    const closed = await pendingChangesRepository.close(pendingUuid, "withdrawn", { uuid: crew.crewUuid, name: null });
    if (!closed) throw new CrewMobileError(409, "already_decided", ALREADY_DECIDED);
    await deleteFiles(parseFiles(row.stagedAttachments));
  },

  async listForOffice(query: ListSubmissionsQuery): Promise<OfficeCrewSubmissionList> {
    const { rows, total } = await pendingChangesRepository.listForOffice(query, PAGE_SIZE);
    const lists = await loadCrewLists();
    const data = await Promise.all(
      rows.map(async ({ change, firstName, familyName, empNo }) => ({
        ...present(change, lists, change.status === "pending" ? await currentValues(change) : undefined),
        crewUuid: change.crewUuid,
        crewName: [firstName, familyName].filter(Boolean).join(" ") || empNo || "Unknown crew member",
        empNo,
        reviewedByName: change.reviewedByName,
      })),
    );
    return { data, total, page: query.page, pageSize: PAGE_SIZE };
  },

  /** Writes the change to the crew record and closes the submission in one transaction: both happen or neither. */
  async approve(pendingUuid: string, reviewer: Reviewer, overwriteOfficeChanges: boolean): Promise<ApproveSubmissionResult> {
    const lists = await loadCrewLists();
    const db = getDb();
    return db.transaction((tx: unknown) =>
      withPromotionDb(db, tx, async () => {
        const row = await pendingChangesRepository.lockByUuid(pendingUuid);
        if (!row) throw new CrewMobileError(404, "submission_not_found", "This submission was not found.");
        if (row.status !== "pending") throw new CrewMobileError(409, "already_decided", ALREADY_DECIDED);

        const section = sectionOf(row.section);
        if (!CREW_SECTIONS[section].actions.includes(row.action as CrewSubmissionAction)) {
          throw new CrewMobileError(409, "not_allowed", "Crew can no longer change this part of the record. Please reject the submission.");
        }
        const { crewUuid, targetUuid } = row;
        if (!(await membersRepository.findByUuid(crewUuid))) {
          throw new CrewMobileError(409, "record_removed", "This crew member no longer exists. Please reject the submission.");
        }
        const saved = row.action === "create" ? undefined : await findSavedRow(section, crewUuid, targetUuid);
        if (targetUuid && !saved) {
          throw new CrewMobileError(409, "record_removed", "The record was removed after this was sent. Please reject the submission.");
        }
        const current = toFormValues(section, saved);
        const outdated = row.action !== "create" && changedSince(parseValues(row.previousValues), current).length > 0;
        if (outdated && !overwriteOfficeChanges) {
          throw new CrewMobileError(409, "record_changed", "The record was changed after this was sent. Check the values again before approving.");
        }

        const values = parseValues(row.payload);
        if (row.action === "delete") {
          await removeApproved(section, targetUuid!);
        } else {
          // The record or the lists may have changed since it was sent.
          const errors = { ...(await crewPoolRuleErrors(section, values, saved)), ...checkLists(section, values, lists) };
          const problem = Object.values(errors)[0];
          if (problem) throw new CrewMobileError(409, "no_longer_valid", `This can no longer be approved: ${problem}`);
          const files = parseFiles(row.stagedAttachments);
          const recordUuid = Object.keys(values).length
            ? await saveApproved({ section, crewUuid, targetUuid, values, reviewerUuid: reviewer.uuid, lists })
            : targetUuid;
          if (recordUuid) await attachFiles(section, recordUuid, files, crewUuid);
        }
        await pendingChangesRepository.close(pendingUuid, "approved", reviewer);

        return { crewUuid, profile: section === "contact" ? { email: values.email } : {} };
      }),
    );
  },

  async reject(pendingUuid: string, reviewer: Reviewer, reason: string): Promise<void> {
    const row = await pendingChangesRepository.close(pendingUuid, "rejected", reviewer, reason);
    if (row) {
      await deleteFiles(parseFiles(row.stagedAttachments));
      return;
    }
    const exists = await pendingChangesRepository.findByUuid(pendingUuid);
    throw exists
      ? new CrewMobileError(409, "already_decided", ALREADY_DECIDED)
      : new CrewMobileError(404, "submission_not_found", "This submission was not found.");
  },

  async getFile(pendingUuid: string, fileUuid: string): Promise<CrewSubmissionStoredFile> {
    const row = await pendingChangesRepository.findByUuid(pendingUuid);
    const file = row && parseFiles(row.stagedAttachments).find((item) => item.fileUuid === fileUuid);
    if (!file) throw new CrewMobileError(404, "file_not_found", "This file was not found.");
    return file;
  },
};
