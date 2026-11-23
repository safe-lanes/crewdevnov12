import type { Request, Response } from "express";
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { resolveRequestRole } from "../auth/roleResolutionService";
import { recruitmentTab, screeningParents, screeningChildren } from "../../../shared/recruitment-screening-access.mjs";
import { withScreeningTransaction, type ScreeningEffects } from "./screeningDb";
import { authorizeAttachmentSubject, AttachmentAccessError } from "../shared/attachmentAccess";
import { ScreeningActorIdError, validateScreeningActorRequest } from "./screeningActorIds";
import { verifiedCommentHandler } from "./commentAuthorship";
import { SubmissionStampError } from "./submissionStamp";
import { candidateSectionPermissions } from "./sectionPermissions";
import { approverSelectionActions } from "../../../shared/recruitment-section-permissions";
import type { SectionAction } from "../../../shared/recruitment-section-permissions";

class ScreeningAccessError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const refuse = () => { throw new ScreeningAccessError(403, "This screening record is unavailable or you do not have permission to edit it. Ask your administrator to check your access."); };
const ident = (name: string) => sql.identifier(name); // All identifiers below come from the fixed inventory.
const first = async (tx: any, query: any) => (await tx.execute(query)).rows[0];

/** Candidate first, then parent, then child: status checks and writes share one transaction. */
async function authorize(tx: any, req: Request, section: number, read = false) {
  const parent = screeningParents[section - 1], parentKey = `b${section}_uuid`;
  let parentUuid = req.params[`b${section}Uuid`], candidateUuid = req.params.recCanUuid;
  if (read && req.params.attUuid && !req.params.submissionUuid) {
    const att = await first(tx,sql`SELECT id FROM ${ident(`screening_b${section}_attachments`)}
      WHERE att_uuid=${req.params.attUuid} AND NOT is_deleted`);
    if (!att) refuse();
    req.params.id=String(att.id);
  }
  const child = screeningChildren.find(c => c.section === section && c.param && req.params[c.param] !== undefined);
  let childValue: string | number | undefined;
  if (child) {
    const raw = req.params[child.param!];
    if (child.key === "id" && !/^[1-9]\d*$/.test(raw)) refuse();
    childValue = child.key === "id" ? Number(raw) : raw;
    const row = await first(tx, sql`SELECT ${ident(parentKey)} AS parent FROM ${ident(child.table)}
      WHERE ${ident(child.key)}=${childValue} AND NOT is_deleted`);
    if (!row) refuse();
    parentUuid = row.parent;
  }
  if (!candidateUuid) {
    if (!parentUuid) refuse();
    const row = await first(tx, sql`SELECT rec_can_uuid FROM ${ident(parent)}
      WHERE ${ident(parentKey)}=${parentUuid} AND NOT is_deleted`);
    if (!row) refuse();
    candidateUuid = row.rec_can_uuid;
  }
  const candidate = await first(tx, sql`SELECT rec_can_uuid,status FROM recruitment_candidates_v2
    WHERE rec_can_uuid=${candidateUuid} AND NOT is_deleted ${read ? sql`FOR SHARE` : sql`FOR UPDATE`}`);
  if (!candidate) refuse();
  const tab = recruitmentTab(candidate.status);
  if (!tab) throw new ScreeningAccessError(403, "This candidate's status has no Recruitment tab. Ask your administrator to review it before editing screening.");
  const resolution = await resolveRequestRole(req, tx);
  if (!resolution.ok) refuse();
  // No role-name/category exemptions. Read the persisted tab grant in this transaction.
  const grant = await first(tx, sql`SELECT a.id FROM adm_roleaccess_ac a
    JOIN adm_menumaster_ac m ON m.muid=a.menu_id
    JOIN adm_menumaster_ac p ON p.muid=m.parent_menu AND p.name='Recruitment' AND p.is_active AND NOT p.is_deleted
    WHERE a.role_id=${resolution.ok ? resolution.role.roleId : ""} AND ${read ? sql`a.canview` : sql`(a.cancreate OR a.canedit OR a.candelete)`} AND NOT a.is_deleted
      AND m.name=${tab} AND m.is_active AND NOT m.is_deleted`);
  if (!grant) throw new ScreeningAccessError(403, read
    ? `You need View permission for Recruitment — ${tab} to open this history. Ask your administrator to check your access.`
    : `You do not have permission to change Recruitment — ${tab}. Ask your administrator to check your access.`);
  const rights = (await candidateSectionPermissions(tx,req,candidateUuid!,candidate.status,read))[section-1];
  if (read && !rights.view)
    throw new ScreeningAccessError(403,`You do not have permission to view B${section}. Ask your administrator to check your access.`);
  const lockedParent = await first(tx, sql`SELECT ${ident(parentKey)} AS parent FROM ${ident(parent)}
    WHERE rec_can_uuid=${candidateUuid} AND NOT is_deleted ${read ? sql`FOR SHARE` : sql`FOR UPDATE`}`);
  if (parentUuid && lockedParent?.parent !== parentUuid) refuse();
  parentUuid = lockedParent?.parent;
  if (child) {
    const locked = await first(tx, sql`SELECT ${ident(child.key)} FROM ${ident(child.table)}
      WHERE ${ident(child.key)}=${childValue} AND ${ident(parentKey)}=${parentUuid}
      AND NOT is_deleted FOR UPDATE`);
    if (!locked) refuse();
  }
  // Existing clients may echo matching ownership; never let it change persisted ownership.
  const ownership: Record<string, unknown> = { recCanUuid: candidateUuid, rec_can_uuid: candidateUuid,
    candidateUuid, candidateId: candidateUuid, [parentKey]: parentUuid, [`b${section}Uuid`]: parentUuid };
  if (child) {
    ownership[child.key] = childValue;
    ownership[child.param!] = childValue;
  }
  for (const [key, expected] of Object.entries(read ? {} : ownership)) {
    if (!req.body || !(key in req.body)) continue;
    if (expected === undefined || String(req.body[key]) !== String(expected)) refuse();
    delete req.body[key];
  }
  return rights;
}

export function requireSectionActions(res: Response, actions: SectionAction[]) {
  const rights = res.locals.recruitmentSectionRights;
  for (const action of new Set(actions))
    if (!rights?.[action]) throw new SubmissionStampError(403,
      `You do not have ${action[0].toUpperCase()+action.slice(1)} permission for this screening section. Ask your administrator to check your access.`);
}

type Handler = (req: Request, res: Response) => Promise<any>;
/** Wrap exported controllers, so alternate route spellings cannot omit authorization. */
export function protectScreeningController<T extends Record<string, Handler>>(section: number, controller: T): T {
  return Object.fromEntries(Object.entries(controller).map(([name, handler]) => [name,
    !/^(upsert$|create|update|delete)/.test(name)
      ? (/^(get|serveAttachment)/.test(name) ? protectScreeningHistoryRead(section,handler) : handler)
      : async (req: Request, res: Response) => {
      if (!req.user) return res.status(401).json({ message: "Sign in before changing Recruitment screening." });
      const sendJson = res.json;
      let body: any, responded = false;
      const effects: ScreeningEffects = { commit: [], rollback: [] };
      try {
        const base = getDb();
        await base.transaction(async (tx: any) => {
          const rights = await authorize(tx, req, section);
          res.locals.recruitmentSectionRights = rights;
          const selectionOnly = section === 8 && name === "upsert" && Array.isArray(req.body?.selectedApproverUuids) &&
            Object.keys(req.body).every(key => key === "selectedApproverUuids" || key === "submitSection" && req.body[key] === false);
          if (name !== "updateAggregate" && !selectionOnly)
            requireSectionActions(res,[name.startsWith("create") ? "create" : name.startsWith("delete") ? "delete" : "edit"]);
          if (section === 8 && name === "upsert" && Array.isArray(req.body?.selectedApproverUuids)) {
            const previous = (await first(tx,sql`SELECT selected_approver_uuids FROM screening_b8_shortlisting
              WHERE rec_can_uuid=${req.params.recCanUuid} AND NOT is_deleted`))?.selected_approver_uuids ?? [];
            requireSectionActions(res,approverSelectionActions(previous,req.body.selectedApproverUuids));
          }
          validateScreeningActorRequest(section, req.body);
          await withScreeningTransaction(base, tx, async () => {
            // Do not report success until COMMIT; roll back controller-handled errors too.
            res.json = ((value: any) => { body = value; responded = true; return res; }) as Response["json"];
            await (name === "createComment" || name === "updateComment"
              ? verifiedCommentHandler(section, name === "updateComment") : handler)(req, res);
            if (!responded || res.statusCode >= 400) throw new ScreeningAccessError(res.statusCode >= 400 ? res.statusCode : 500, "Screening could not be saved. Reload it and try again.");
          }, effects);
        });
        for (const cleanup of effects.commit) {
          try { await cleanup(); } catch { console.error("[Recruitment screening] Committed file cleanup needs attention."); }
        }
        res.json = sendJson;
        return res.json(res.locals.recruitmentSectionRights?.view ? body : { saved:true });
      } catch (error) {
        for (const cleanup of effects.rollback.reverse()) {
          try { await cleanup(); } catch { console.error("[Recruitment screening] Staged file cleanup needs attention."); }
        }
        res.json = sendJson;
        if (error instanceof ScreeningActorIdError)
          return res.status(400).json({ message: error.message });
        if (error instanceof SubmissionStampError)
          return res.status(error.status).json({ message: error.message });
        if (error instanceof ScreeningAccessError)
          return res.status(error.status).json(responded ? body : { message: error.message });
        console.error("[Recruitment screening] Write failed", error instanceof Error ? error.name : "Unknown error");
        return res.status(500).json({ message: "Screening could not be saved. Reload it and try again, or contact your administrator." });
      }
    }])) as T;
}

/** Historical reads retain the current tab's View and the existing candidate/category boundary. */
export function protectScreeningHistoryRead(section: number, handler: Handler): Handler {
  return async (req, res) => {
    if (!req.user) return res.status(401).json({ message: "Sign in before opening screening history." });
    try {
      if (req.method==="POST" && req.path.endsWith("/approver-details")) {
        if(typeof req.body?.candidateUuid!=="string") throw new ScreeningAccessError(403,"Choose a candidate before viewing screening approvers.");
        req.params.recCanUuid=req.body.candidateUuid;
      }
      if(req.params.recCanUuid)await authorizeAttachmentSubject(req,"Recruitment",req.params.recCanUuid,"candidate");
      const base = getDb();
      return await base.transaction(async (tx: any) => {
        await authorize(tx, req, section, true);
        return withScreeningTransaction(base, tx, () => handler(req, res));
      });
    } catch (error) {
      const status = error instanceof ScreeningAccessError || error instanceof AttachmentAccessError ? error.status : 500;
      return res.status(status).json({ message: status === 500
        ? "Screening history could not be loaded. Try again, or contact your administrator."
        : "This screening history is unavailable or you do not have permission to open it. Ask your administrator to check your access." });
    }
  };
}
