/**
 * Crew Import Controller
 * 
 * Endpoints:
 * - GET  /import/template   — Download blank Excel template
 * - POST /import/validate   — Dry-run validation (no data written)
 * - POST /import/execute    — Confirmed import (transaction-based)
 */
import { Request, Response } from "express";
import { generateImportTemplate } from "../services/importTemplate";
import {
  validateImportData,
  executeImport,
  generateErrorReport,
} from "../services/crewImportService";
import { importAttachmentsZip } from "../services/crewAttachmentImportService";
import { readableImportCrew } from "../middleware/bulkAccess";
import { CrewWriteError, requireCrewAction } from "../middleware/writeAccess";
import {personalActionAllowed} from "../personalReadScope";
import { medicalWriteAllowed } from "../medicalWritePermissions";
import {briefingActionAllowed} from "../briefingReadScope";
import { crewWriteFamilies } from "../../../../shared/crew-write-policy.mjs";
import { getTableName, sql } from "drizzle-orm";
import { getDb } from "../../db";

export const crewImportController = {
  /**
   * Download the blank crew import Excel template
   */
  async downloadTemplate(req: Request, res: Response) {
    try {
      const buffer = await generateImportTemplate();

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        "attachment; filename=SAIL_Crew_Import_Template.xlsx"
      );
      res.send(buffer);
    } catch (error: any) {
      console.error("Error generating import template:", error);
      res.status(500).json({ error: "Failed to generate import template" });
    }
  },

  /**
   * Validate the uploaded Excel file without importing anything.
   * Returns a validation summary and any errors found.
   */
  async validate(req: Request, res: Response) {
    try {
      // The file should be sent as raw body (application/octet-stream)
      // or as a base64-encoded JSON field
      let buffer: Buffer;

      if (req.body && req.body.fileData) {
        // Base64 encoded file data in JSON body
        buffer = Buffer.from(req.body.fileData, "base64");
      } else if (req.body && Buffer.isBuffer(req.body)) {
        buffer = req.body;
      } else {
        return res.status(400).json({
          error: "No file provided",
          message: "Send the Excel file as base64-encoded 'fileData' field in JSON body, or as raw binary body with Content-Type: application/octet-stream",
        });
      }

      const result = await validateImportData(buffer);

      if (!result.isValid) {
        // Generate downloadable error report
        const errorReportBuffer = await generateErrorReport(result.errors);
        const errorReportBase64 = errorReportBuffer.toString("base64");

        return res.json({
          ...result,
          errorReport: errorReportBase64,
          errorReportFilename: "SAIL_Import_Errors.xlsx",
        });
      }

      res.json(result);
    } catch (error: any) {
      console.error("Error validating import file:", error);
      res.status(500).json({
        error: "Failed to validate import file",
        message: error.message,
      });
    }
  },

  /**
   * Execute the actual import.
   * This runs validation first, then imports in a single transaction.
   * If any row fails, the entire import is rolled back.
   */
  async execute(req: Request, res: Response) {
    try {
      let buffer: Buffer;

      if (req.body && req.body.fileData) {
        buffer = Buffer.from(req.body.fileData, "base64");
      } else if (req.body && Buffer.isBuffer(req.body)) {
        buffer = req.body;
      } else {
        return res.status(400).json({
          error: "No file provided",
          message: "Send the Excel file as base64-encoded 'fileData' field in JSON body, or as raw binary body with Content-Type: application/octet-stream",
        });
      }

      const result = await executeImport(buffer, async counts => {
        for (const [key, count] of Object.entries(counts)) {
          if (!count) continue;
          if(["crew","personalDetails","addresses","familyInfo","children","nok"].includes(key)&&!personalActionAllowed("create"))
            throw new CrewWriteError(403,"Restricted");
          const family = key === "seaService" ? "sea-service" : key === "doctorVisits" ? "doctor-visits" : key;
          if(["briefings","debriefings"].includes(family)&&!briefingActionAllowed("create"))
            throw new CrewWriteError(403,"Restricted");
          const config = (crewWriteFamilies as Record<string, {menu:string}>)[family];
          await requireCrewAction(req, config?.menu ?? "Crew Database", "create");
          if ((family === "medicals" || family === "doctor-visits") &&
              !await medicalWriteAllowed(req, ["create"], family === "medicals" ? ["fitness", "clinical"] : ["doctorVisits"]))
            throw new CrewWriteError(403, "Restricted: a required Medical import action is denied.");
        }
      });

      if (!result.success) {
        // Generate downloadable error report
        if (result.errors.length > 0) {
          const errorReportBuffer = await generateErrorReport(result.errors);
          const errorReportBase64 = errorReportBuffer.toString("base64");

          return res.status(400).json({
            ...result,
            errorReport: errorReportBase64,
            errorReportFilename: "SAIL_Import_Errors.xlsx",
          });
        }
        return res.status(400).json(result);
      }

      res.json(result);
    } catch (error: any) {
      if (error instanceof CrewWriteError) return res.status(error.status).json({ error: error.message });
      console.error("Error executing import:", error);
      res.status(500).json({
        error: "Import failed",
        message: error.message,
      });
    }
  },

  /**
   * Import a ZIP of attachment files, attaching each to the record identified by
   * its `<Employee ID>/<Attachment Ref>/<file>` folder path inside the ZIP.
   * Unmatched or invalid files are skipped and reported rather than failing the
   * whole upload.
   */
  async importAttachments(req: Request, res: Response) {
    try {
      let buffer: Buffer;

      if (req.body && req.body.fileData) {
        buffer = Buffer.from(req.body.fileData, "base64");
      } else if (req.body && Buffer.isBuffer(req.body)) {
        buffer = req.body;
      } else {
        return res.status(400).json({
          error: "No file provided",
          message: "Send the ZIP file as raw binary body with Content-Type: application/zip (or application/octet-stream).",
        });
      }

      const previewOnly = req.query.preview === "1" || req.query.preview === "true";
      const replaceExisting = req.query.replaceExisting === "1" || req.query.replaceExisting === "true";
      const crews = new Set<string>();
      const authorizeRecord = async (crewUuid: string, table: any, replacing: boolean) => {
        const config = Object.values(crewWriteFamilies).find(f => f.table === getTableName(table));
        if(config&&["crew_briefings","crew_debriefings"].includes(config.table)&&
          (!briefingActionAllowed("create")||(replacing&&
            (!briefingActionAllowed("edit")||!briefingActionAllowed("delete")))))
          throw new CrewWriteError(403,"Restricted");
        if (!config) throw new CrewWriteError(403, "Unclassified attachment family.");
        await requireCrewAction(req, config.menu, "create");
        if (config.menu === "CP Medical" && !await medicalWriteAllowed(req,
          replacing ? ["create", "edit", "delete"] : ["create"],
          [config.table === "crew_doctor_visits" ? "doctorVisits" : "clinical"]))
          throw new CrewWriteError(403, "Restricted: Clinical attachment import is denied.");
        if (replacing) {
          await requireCrewAction(req, config.menu, "edit");
          await requireCrewAction(req, config.menu, "delete");
        }
        crews.add(crewUuid);
      };
      if (!previewOnly) {
        await importAttachmentsZip(buffer, { previewOnly: true, replaceExisting,
          canAccessCrew: readableImportCrew(req), authorizeRecord });
        for (const crewUuid of [...crews].sort())
          await getDb().execute(sql`SELECT crew_uuid FROM crew_members_v2 WHERE crew_uuid=${crewUuid} FOR UPDATE`);
      }
      const result = await importAttachmentsZip(buffer, { previewOnly, replaceExisting,
        canAccessCrew: readableImportCrew(req), authorizeRecord: previewOnly ? undefined : authorizeRecord });
      res.json(result);
    } catch (error: any) {
      if (error instanceof CrewWriteError) return res.status(error.status).json({ error: error.message });
      console.error("Error importing attachments:", error);
      res.status(500).json({
        error: "Attachment import failed",
        message: error.message,
      });
    }
  },
};
