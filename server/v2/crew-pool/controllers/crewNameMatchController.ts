import { Router, raw, type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb } from '../../db';
import { isAnonymousDevelopmentBypassEnabled } from '../../../config/authentication.mjs';
import { crewAssignments, crewMembersV2 } from '../../../../shared/v2/crew-pool/schema';
import { accessControlService } from '../../admin/services/accessControlService';
import { resolveRequestRole } from '../../auth/roleResolutionService';
import { resolveTrustedVesselScope } from '../../company-forms/trustedPrincipalService';
import { CrewMatchCapacityError, matchCrewNames } from '../services/crew-name-match/matcher';
import { buildNameReport, CrewMatchError, eligibleSheets, makeNameTemplate, MAX_BYTES, MAX_ROWS, parseNameRows, readNameWorkbook } from '../services/crew-name-match/workbook';

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function respondError(res: Response, error: unknown) {
  if (error instanceof CrewMatchCapacityError) return res.status(400).json({ error: error.message });
  if (error instanceof CrewMatchError) return res.status(error.status).json({ error: error.message });
  // Do not expose workbook contents, names, or database details in errors/logs.
  console.error('[crew-name-match] Request failed', error instanceof Error ? error.name : 'UnknownError');
  return res.status(500).json({ error: 'Crew matching could not complete. No report or data changes were made. Please retry.' });
}

export async function requireCrewMatchAccess(req: Request, res: Response, next: NextFunction) {
  try {
    // Match the application's explicit local-development auth mode. Never use
    // this path in production, with JWT authentication configured, or to bypass
    // role checks for a supplied user (including dev impersonation tokens).
    const devBypass = isAnonymousDevelopmentBypassEnabled();
    if (!req.user && devBypass) {
      res.locals.crewMatchDb = getDb(); // Tenant scoping still applies.
      res.locals.crewMatchVessels = null;
      res.setHeader('Cache-Control', 'no-store');
      next();
      return;
    }
    const userId = Number(req.user?.id);
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new CrewMatchError('Sign in before using Crew Match.', 401);
    const resolution = await resolveRequestRole(req);
    if (!resolution.ok) throw new CrewMatchError('Unable to resolve your SAIL role.', 403);
    const { roleId, roleName, roleType, masterUserType, masterUserId } = resolution.role;
    const office = ['office', 'sail admin'].includes(roleType.trim().toLowerCase()) &&
      ['office', 'sail admin'].includes(masterUserType.trim().toLowerCase());
    const ship = ['ship', 'vessel'].includes(roleType.trim().toLowerCase()) &&
      ['ship', 'vessel'].includes(masterUserType.trim().toLowerCase());
    if (!office && !ship) throw new CrewMatchError('Your role is not eligible to search crew records.', 403);
    const { permissions } = await accessControlService.getMyPermissions(roleId, roleName, roleType);
    const allowed = ['crew database', 'terminated'].every(name => permissions.some(p => p.menuName?.trim().toLowerCase() === name && p.canview));
    if (!allowed) throw new CrewMatchError('Crew Match requires view permission for both Crew Database and Terminated. A partial search would give misleading results.', 403);
    const vessels = ship ? await resolveTrustedVesselScope(masterUserId) : null;
    if (ship && !vessels?.length) throw new CrewMatchError('No permitted vessel could be found for your account. Ask your administrator to check your vessel assignment.', 403);
    res.locals.crewMatchDb = getDb();
    res.locals.crewMatchVessels = vessels;
    res.setHeader('Cache-Control', 'no-store');
    next();
  } catch (error) { respondError(res, error); }
}

export const crewNameMatchController = {
  async template(_req: Request, res: Response) {
    res.locals.crewMatchProcessing = true;
    try { res.type(MIME).attachment('SAIL_Crew_Names_Template.xlsx').send(await makeNameTemplate()); }
    catch (error) { respondError(res, error); }
    finally { res.locals.crewMatchProcessing = false; res.locals.crewMatchRelease?.(); }
  },
  async inspect(req: Request, res: Response) {
    res.locals.crewMatchProcessing = true;
    try {
      const workbook = await readNameWorkbook(req.body);
      res.json({ sheets: eligibleSheets(workbook), maxRows: MAX_ROWS, maxBytes: MAX_BYTES });
    } catch (error) { respondError(res, error); }
    finally { res.locals.crewMatchProcessing = false; res.locals.crewMatchRelease?.(); }
  },
  async report(req: Request, res: Response) {
    res.locals.crewMatchProcessing = true;
    try {
      if (typeof req.query.sheet !== 'string' || typeof req.query.filename !== 'string' || req.query.filename.length > 255) {
        throw new CrewMatchError('Provide a worksheet selection and input filename (maximum 255 characters).');
      }
      const workbook = await readNameWorkbook(req.body);
      const inputs = parseNameRows(workbook, req.query.sheet);
      const database: ReturnType<typeof getDb> = res.locals.crewMatchDb;
      const snapshotAt = new Date().toISOString();
      const vessels: readonly string[] | null = res.locals.crewMatchVessels ?? null;
      const vesselCrew = vessels ? database.select({ crewUuid: crewAssignments.crewUuid })
        .from(crewAssignments).where(and(
          inArray(crewAssignments.vesselUuid, [...vessels]), eq(crewAssignments.isCurrent, true),
          eq(crewAssignments.isDeleted, false), eq(crewAssignments.assignmentType, 'OnBoard'),
          or(isNull(crewAssignments.signOffDate), eq(crewAssignments.signOffDate, '')),
        )) : null;
      const crews = await database.select({
        crewUuid: crewMembersV2.crewUuid, empNo: crewMembersV2.empNo,
        firstName: crewMembersV2.firstName, middleName: crewMembersV2.middleName, familyName: crewMembersV2.familyName,
        status: crewMembersV2.status, isActive: crewMembersV2.isActive, archivedAt: crewMembersV2.archivedAt, isDeleted: crewMembersV2.isDeleted,
      }).from(crewMembersV2).where(and(eq(crewMembersV2.isDeleted, false),
        vesselCrew ? inArray(crewMembersV2.crewUuid, vesselCrew) : undefined));
      const results = matchCrewNames(inputs, crews);
      const report = await buildNameReport(results, { filename: req.query.filename, worksheet: req.query.sheet, snapshotAt });
      res.type(MIME).attachment('SAIL_Crew_Name_Match.xlsx').send(report);
    } catch (error) { respondError(res, error); }
    finally { res.locals.crewMatchProcessing = false; res.locals.crewMatchRelease?.(); }
  },
};

// These limits apply only to this feature, not existing imports/converters.
let inFlight = 0;
export const crewNameMatchRouter = Router();
crewNameMatchRouter.use(requireCrewMatchAccess);
crewNameMatchRouter.use(rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many Crew Match requests. Please wait one minute and retry.' } }));
crewNameMatchRouter.use((_req, res, next) => {
  if (inFlight >= 2) { res.status(429).json({ error: 'Crew Match is busy. Please retry shortly.' }); return; }
  inFlight++;
  let released = false;
  const release = () => { if (!released && !res.locals.crewMatchProcessing) { released = true; inFlight--; } };
  res.locals.crewMatchRelease = release;
  res.once('finish', release);
  res.once('close', release);
  next();
});
crewNameMatchRouter.get('/template', crewNameMatchController.template);
crewNameMatchRouter.use(raw({ type: 'application/octet-stream', limit: MAX_BYTES, inflate: false }));
crewNameMatchRouter.post('/inspect', crewNameMatchController.inspect);
crewNameMatchRouter.post('/report', crewNameMatchController.report);
crewNameMatchRouter.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  if (error?.type === 'entity.too.large') { res.status(413).json({ error: `Workbook exceeds the ${MAX_BYTES}-byte upload limit.` }); return; }
  if (error?.status === 415) { res.status(415).json({ error: 'Upload an uncompressed HTTP body containing a standard .xlsx workbook.' }); return; }
  respondError(res, error);
});
