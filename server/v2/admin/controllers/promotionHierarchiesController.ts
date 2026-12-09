import { Request, Response } from "express";
import { promotionHierarchiesService } from "../services/promotionHierarchiesService";
import { insertAdmPromotionHierarchyV2Schema } from "../../../../shared/v2/admin/types";
import { HierarchyConfigurationError } from "../../../../shared/promotion-hierarchy";

const hierarchyInput = insertAdmPromotionHierarchyV2Schema.pick({
  groupName: true, rankPath: true, rankPriorities: true, isActive: true,
}).strict();
const failure = (res: Response, error: unknown) => {
  if (error instanceof HierarchyConfigurationError) return res.status(400).json({ error: error.message });
  if (error instanceof Error && error.message.includes("not found")) return res.status(404).json({ error: error.message });
  if ((error as any)?.code === "23505") return res.status(409).json({ error: "Promotion configuration changed. Refresh and try again." });
  console.error("Promotion hierarchy operation failed:", error);
  return res.status(500).json({ error: "Unable to save promotion hierarchy. No changes were applied." });
};

export const promotionHierarchiesController = {
  async getAll(req: Request, res: Response) {
    try {
      const hierarchies = await promotionHierarchiesService.getAll();
      res.json(hierarchies);
    } catch (error) {
      console.error("Error fetching promotion hierarchies:", error);
      res.status(500).json({ error: "Failed to fetch promotion hierarchies" });
    }
  },

  async getById(req: Request, res: Response) {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid promotion hierarchy ID" });
      }
      const hierarchy = await promotionHierarchiesService.getById(id);
      res.json(hierarchy);
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error fetching promotion hierarchy:", error);
      res.status(500).json({ error: "Failed to fetch promotion hierarchy" });
    }
  },

  async create(req: Request, res: Response) {
    try {
      const result = hierarchyInput.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ error: "Invalid promotion hierarchy data", details: result.error.issues });
      }
      const auditUserUuid = req.user?.id != null ? String(req.user.id) : null;
      const payload = { ...result.data, auditUserUuid };
      const hierarchy = await promotionHierarchiesService.create(payload);
      res.status(201).json(hierarchy);
    } catch (error) { failure(res, error); }
  },

  async update(req: Request, res: Response) {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid promotion hierarchy ID" });
      }
      const result = hierarchyInput.partial().safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ error: "Invalid promotion hierarchy data", details: result.error.issues });
      }
      const auditUserUuid = req.user?.id != null ? String(req.user.id) : null;
      const payload = { ...result.data, auditUserUuid };
      const hierarchy = await promotionHierarchiesService.updateById(id, payload);
      res.json(hierarchy);
    } catch (error) { failure(res, error); }
  },

  async delete(req: Request, res: Response) {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid promotion hierarchy ID" });
      }
      const success = await promotionHierarchiesService.deleteById(id, req.user?.id != null ? String(req.user.id) : null);
      if (!success) {
        return res.status(404).json({ error: "Promotion hierarchy not found" });
      }
      res.json({ success: true, message: "Promotion hierarchy deleted successfully" });
    } catch (error) { failure(res, error); }
  },
};
