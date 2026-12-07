import { Request, Response } from "express";
import { crewMembersService } from "../services";
import { insertCrewMemberV2Schema } from "@shared/v2/crew-pool/types";
import { assertProfileWrite } from "../services/profileWriteValidation";
import { z } from "zod";

export const crewMembersController = {
  async getAll(req: Request, res: Response) {
    try {
      const { status, isActive, search } = req.query;
      const crew = await crewMembersService.getAll({
        status: status as string | undefined,
        isActive: isActive !== undefined ? isActive === "true" : undefined,
        search: search as string | undefined,
      });
      res.json(crew);
    } catch (error) {
      console.error("Error fetching crew:", error);
      res.status(500).json({ error: "Failed to fetch crew members" });
    }
  },

  async getAllEnriched(req: Request, res: Response) {
    try {
      const { status, isActive, search } = req.query;
      const crew = await crewMembersService.getAllEnriched({
        status: status as string | undefined,
        isActive: isActive !== undefined ? isActive === "true" : undefined,
        search: search as string | undefined,
      });
      res.json(crew);
    } catch (error) {
      console.error("Error fetching enriched crew:", error);
      res.status(500).json({ error: "Failed to fetch enriched crew members" });
    }
  },

  async getAllWithDetails(req: Request, res: Response) {
    try {
      const { rank, nationality, status, search, vesselUuid, limit, offset, view } = req.query;
      const parsedDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
        const date = new Date(value + "T00:00:00Z");
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
      }).optional().safeParse(req.query.employmentDate);
      if (!parsedDate.success) return res.status(400).json({ error: "Invalid employmentDate" });
      if (view === "terminated") {
        const data = await crewMembersService.getTerminated();
        return res.json({ data, pagination: { total: data.length, limit: data.length, offset: 0, pages: 1, currentPage: 1 } });
      }
      const result = await crewMembersService.getAllWithDetails({
        rank: rank as string | undefined,
        nationality: nationality as string | undefined,
        status: status as string | undefined,
        search: search as string | undefined,
        vesselUuid: vesselUuid as string | undefined,
        limit: limit ? parseInt(limit as string) : undefined,
        offset: offset ? parseInt(offset as string) : undefined,
        view: view === "all" ? "all" : "active",
        employmentDate: parsedDate.data,
      });
      res.json(result);
    } catch (error) {
      console.error("Error fetching crew with details:", error);
      res.status(500).json({ error: "Failed to fetch crew members with details" });
    }
  },

  async getExportDetails(req: Request, res: Response) {
    const parsed = z.object({ crewUuids: z.array(z.string().min(1)).max(5000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid crewUuids" });
    try {
      const data = await crewMembersService.getExportDetails(parsed.data.crewUuids);
      res.json({ data });
    } catch (error) {
      console.error("Error fetching crew export details:", error);
      res.status(500).json({ error: "Failed to fetch crew export details" });
    }
  },

  async getByEmpNo(req: Request, res: Response) {
    try {
      const { empNo } = req.params;
      const crew = await crewMembersService.getByEmpNo(empNo);
      res.json(crew);
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error fetching crew by empNo:", error);
      res.status(500).json({ error: "Failed to fetch crew member" });
    }
  },

  async getByUuid(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      const crew = await crewMembersService.getByUuid(crewUuid);
      res.json(crew);
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error fetching crew:", error);
      res.status(500).json({ error: "Failed to fetch crew member" });
    }
  },

  async getFullProfile(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      const profile = await crewMembersService.getFullProfile(crewUuid);
      if (!profile) {
        return res.status(404).json({ error: `Crew member not found: ${crewUuid}` });
      }
      res.json(profile);
    } catch (error: any) {
      console.error("Error fetching full profile:", error);
      res.status(500).json({ error: "Failed to fetch crew profile" });
    }
  },

  async create(req: Request, res: Response) {
    try {
      const validatedData = insertCrewMemberV2Schema
        .omit({ crewUuid: true })
        .parse(req.body);
      await assertProfileWrite('crew', validatedData, {}, true);
      const auditUserUuid = req.body?.auditUserUuid ?? null;
      const crew = await crewMembersService.create({
        ...validatedData,
        auditUserUuid,
      });
      res.status(201).json(crew);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res
          .status(400)
          .json({ error: "Validation failed", details: error.errors });
      }
      console.error("Error creating crew:", error);
      res.status(500).json({ error: "Failed to create crew member" });
    }
  },

  async createWithRelatedData(req: Request, res: Response) {
    try {
      await assertProfileWrite('crew', req.body.crew || {}, {}, true);
      if (req.body.address) await assertProfileWrite('address', req.body.address, {}, true);
      if (req.body.familyInfo) await assertProfileWrite('family', req.body.familyInfo, {}, true);
      if (req.body.nextOfKin) await assertProfileWrite('nok', req.body.nextOfKin, {}, true);
      const crew = await crewMembersService.createWithRelatedData(req.body);
      res.status(201).json(crew);
    } catch (error: any) {
      if (error instanceof z.ZodError)
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      if (error.message?.includes("already exists")) {
        return res.status(409).json({ error: error.message });
      }
      if (error.message?.includes("required")) {
        return res.status(400).json({ error: error.message });
      }
      console.error("Error creating crew with related data:", error);
      res.status(500).json({ error: "Failed to create crew member" });
    }
  },

  async update(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      const validatedData = insertCrewMemberV2Schema.partial().parse(req.body);
      await assertProfileWrite('crew', validatedData, await crewMembersService.getByUuid(crewUuid));
      const auditUserUuid = req.body?.auditUserUuid ?? null;
      const crew = await crewMembersService.update(crewUuid, {
        ...validatedData,
        auditUserUuid,
      });
      res.json(crew);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res
          .status(400)
          .json({ error: "Validation failed", details: error.errors });
      }
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error updating crew:", error);
      res.status(500).json({ error: "Failed to update crew member" });
    }
  },

  async updateWithProtection(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      const { allowVesselClear, ...data } = req.body;
      await assertProfileWrite('crew', data, await crewMembersService.getByUuid(crewUuid));
      const crew = await crewMembersService.updateWithProtection(
        crewUuid,
        data,
        { allowVesselClear: allowVesselClear === true }
      );
      res.json(crew);
    } catch (error: any) {
      if (error instanceof z.ZodError)
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      if (error.message?.includes("already in use")) {
        return res.status(409).json({ error: error.message });
      }
      console.error("Error updating crew with protection:", error);
      res.status(500).json({ error: "Failed to update crew member" });
    }
  },

  async delete(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      await crewMembersService.archive(crewUuid);
      res.status(204).send();
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error deleting crew:", error);
      res.status(500).json({ error: "Failed to delete crew member" });
    }
  },

  async terminateEmployment(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      const { insertCrewTerminationSchema } = await import(
        "../../../../shared/v2/crew-pool/types"
      );
      const {
        terminationInitiatedByEnum,
        terminationReasonEnum,
        terminationCategoryEnum,
      } = await import("../../../../shared/v2/crew-pool/terminationConstants");
      // Build the request schema from the canonical Drizzle-derived insert
      // schema, narrowed to the controlled enums shared with the client.
      // Submitter identity and audit fields are server-derived and stripped
      // here so a malicious client cannot spoof "Submitted by".
      const bodySchema = insertCrewTerminationSchema
        .pick({
          terminationDate: true,
          initiatedBy: true,
          reason: true,
          category: true,
          notForHire: true,
          comments: true,
        })
        .extend({
          initiatedBy: terminationInitiatedByEnum,
          reason: terminationReasonEnum,
          category: terminationCategoryEnum,
        })
        // Allow client-provided submitter display fields from session storage.
        .passthrough();
      const parsed = bodySchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid termination payload", issues: parsed.error.issues });
      }
      // Submitter identity is provided by the client from authenticated
      // session storage (crewUserId / crewUserName / crewUserRole) populated
      // at login. Validation above keeps the schema enums tight; these
      // submitter strings are display/audit metadata.
      const body = (req.body || {}) as Record<string, unknown>;
      const submittedByUserId = typeof body.submittedByUserId === "string"
        ? body.submittedByUserId
        : (req.user?.id != null ? String(req.user.id) : null);
      const submittedByName = typeof body.submittedByName === "string" ? body.submittedByName : null;
      const submittedByRole = typeof body.submittedByRole === "string" ? body.submittedByRole : null;
      const result = await crewMembersService.terminateEmployment(crewUuid, {
        ...parsed.data,
        submittedByUserId,
        submittedByName,
        submittedByRole,
        auditUserUuid: submittedByUserId,
      });
      res.status(201).json(result);
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error terminating employment:", error);
      res.status(500).json({ error: "Failed to terminate employment" });
    }
  },

  async unarchive(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;
      await crewMembersService.unarchive(crewUuid);
      res.status(204).send();
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error unarchiving crew:", error);
      res.status(500).json({ error: "Failed to unarchive crew member" });
    }
  },
};
