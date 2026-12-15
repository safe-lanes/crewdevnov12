import type { Request, Response } from "express";
import { dashboardService } from "../services/dashboardService";
import { crewMembersService } from "../services";
import { rankResolutionService } from "../../rest-hours/services/rankResolutionService";
import { requestDashboardReadAccess } from "../dashboardReadScope";
import { liveRankTexts } from "../../shared/ranks/liveTrainingAccountsRankColumns";

export const dashboardController = {
  async getDashboardSummary(req: Request, res: Response) {
    try {
      const { crewUuid } = req.params;

      if (!crewUuid) {
        return res.status(400).json({ error: "Crew UUID is required" });
      }

      let access;
      try {
        access = await requestDashboardReadAccess(req);
      } catch (accessError) {
        console.error("[DashboardPermissions] Unable to establish Part A access", accessError);
        return res.status(503).json({
          error: "Restricted",
          message: "Part A access could not be verified.",
        });
      }

      res.set("Cache-Control", "private, no-store, no-cache, must-revalidate, proxy-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
      res.set("X-Crew-Dashboard", access.allowed ? "Allowed" : "Restricted");

      if (!access.allowed) {
        return res.status(403).json({ error: "Restricted" });
      }

      const dashboard = await dashboardService.getDashboardSummary(crewUuid);

      if (!dashboard) {
        return res.status(404).json({ error: "Crew member not found" });
      }

      return res.json(dashboard);
    } catch (error: any) {
      console.error("Error fetching crew dashboard:", error);
      return res.status(500).json({
        error: error.message || "Failed to fetch dashboard summary",
      });
    }
  },

  async getDashboardByEmpNo(req: Request, res: Response) {
    try {
      const { empNo } = req.params;

      if (!empNo) {
        return res.status(400).json({ error: "Employee number is required" });
      }

      const crew = await crewMembersService.getByEmpNo(empNo);
      const dashboard = await dashboardService.getDashboardSummary(crew.crewUuid);

      if (!dashboard) {
        return res.status(404).json({ error: "Crew member not found" });
      }

      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      return res.json(dashboard);
    } catch (error: any) {
      if (error.message?.includes("not found")) {
        return res.status(404).json({ error: error.message });
      }
      console.error("Error fetching crew dashboard by empNo:", error);
      return res.status(500).json({
        error: error.message || "Failed to fetch dashboard summary",
      });
    }
  },

  async getRanksAsOf(req: Request, res: Response) {
    try {
      const { date, empNos } = req.body ?? {};
      if (!date || typeof date !== "string") {
        return res.status(400).json({ error: "date (YYYY-MM-DD) is required" });
      }
      if (!Array.isArray(empNos)) {
        return res.status(400).json({ error: "empNos must be an array" });
      }
      const ids = empNos.filter(
        (x: unknown): x is string => typeof x === "string" && x.length > 0,
      );
      const resolved = await rankResolutionService.resolveRanksAsOfDate(ids, date);
      // Dashboard display: show each rank by its current Rank Master name.
      const liveNames = await liveRankTexts(Object.values(resolved));
      const data = Object.fromEntries(
        Object.entries(resolved).map(([empNo, rank]) => [empNo, liveNames.get(rank) ?? rank]),
      );
      res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.set("Pragma", "no-cache");
      res.set("Expires", "0");
      return res.json({ data });
    } catch (error: any) {
      console.error("Error resolving ranks as of date:", error);
      return res.status(500).json({ error: error.message || "Failed to resolve ranks" });
    }
  },
};
