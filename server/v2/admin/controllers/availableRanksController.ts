import { Request, Response } from "express";
import { availableRanksService } from "../services";
import { insertAdmAvailableRankV2Schema } from "../../../../shared/v2/admin/types";
import { z } from "zod";
import { RankMasterRuleError } from "../services/rankMasterRules";

function rankRuleMessage(error: any): string | undefined {
  if (error instanceof RankMasterRuleError) return error.message;
  const dbError = error?.cause ?? error;
  const text = String(dbError?.message ?? "");
  if (/^RANK_(CODE|LABEL)_[A-Z]+: /.test(text)) return text.replace(/^RANK_[A-Z_]+: /, "");
  if (dbError?.code === "23505" && String(dbError?.constraint ?? "").startsWith("uq_adm_available_ranks_v2_")) {
    return "Another rank already uses this rank code or label.";
  }
  return undefined;
}

export const availableRanksController = {
  async getAll(req: Request, res: Response) {
    try {
      const companyOnly = req.query.companyOnly === "true";
      const ranks = await availableRanksService.getAll(companyOnly);
      res.json(ranks);
    } catch (error) {
      console.error("Error fetching available ranks:", error);
      res.status(500).json({ error: "Failed to fetch available ranks" });
    }
  },

  async create(req: Request, res: Response) {
    try {
      const result = insertAdmAvailableRankV2Schema
        .omit({ arUuid: true })
        .safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ error: "Invalid rank data", details: result.error.issues });
      }
      const auditUserUuid = req.body?.auditUserUuid ?? null;
      const payload = { ...result.data, auditUserUuid };
      const rank = await availableRanksService.create(payload);
      res.status(201).json(rank);
    } catch (error) {
      const ruleMessage = rankRuleMessage(error);
      if (ruleMessage) return res.status(409).json({ error: ruleMessage });
      console.error("Error creating available rank:", error);
      res.status(400).json({ error: "Invalid rank data" });
    }
  },

  async update(req: Request, res: Response) {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid rank ID" });
      }
      const result = insertAdmAvailableRankV2Schema
        .omit({ arUuid: true })
        .partial()
        .safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({ error: "Invalid rank data", details: result.error.issues });
      }
      const auditUserUuid = req.body?.auditUserUuid ?? null;
      const payload = { ...result.data, auditUserUuid };
      const rank = await availableRanksService.updateById(id, payload);
      res.json(rank);
    } catch (error: any) {
      const ruleMessage = rankRuleMessage(error);
      if (ruleMessage) return res.status(409).json({ error: ruleMessage });
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      if (error.message?.includes("system rank")) {
        return res.status(403).json({ error: error.message });
      }
      console.error("Error updating available rank:", error);
      res.status(400).json({ error: "Invalid rank data" });
    }
  },

  async delete(req: Request, res: Response) {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid rank ID" });
      }
      const deleted = await availableRanksService.deleteById(id);
      if (!deleted) {
        return res.status(404).json({ error: "Rank not found" });
      }
      res.json({ success: true });
    } catch (error: any) {
      if (error.message?.includes("system rank")) {
        return res.status(403).json({ error: error.message });
      }
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error deleting available rank:", error);
      res.status(500).json({ error: "Failed to delete rank" });
    }
  },

  async deleteAll(req: Request, res: Response) {
    try {
      await availableRanksService.deleteAll();
      res.json({ success: true, message: "All ranks cleared successfully" });
    } catch (error) {
      console.error("Error clearing all ranks:", error);
      res.status(500).json({ error: "Failed to clear ranks" });
    }
  },

  async reorder(req: Request, res: Response) {
    try {
      const orders = req.body;
      if (!Array.isArray(orders)) {
        return res.status(400).json({ error: "Invalid reorder data: body must be an array of {id, sortOrder}" });
      }
      const auditUserUuid = orders[0]?.auditUserUuid ?? null;
      const success = await availableRanksService.reorder(orders, auditUserUuid);
      if (!success) {
        return res.status(500).json({ error: "Failed to update rank orders" });
      }
      res.json({ success: true, message: "Rank orders updated successfully" });
    } catch (error) {
      console.error("Error reordering ranks:", error);
      res.status(500).json({ error: "Failed to reorder ranks" });
    }
  },
};
