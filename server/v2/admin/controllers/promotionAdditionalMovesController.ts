import type { Request, Response } from "express";
import { z } from "zod";
import { promotionAdditionalMovesService as service } from "../../promotions/services/promotionAdditionalMovesService";
import { DestinationError } from "../../promotions/services/promotionDestinationsService";

const input = z.object({ sourceRankUuid: z.string().uuid(), targetRankUuid: z.string().uuid() }).strict();
function failure(res: Response, error: unknown) {
  if (error instanceof DestinationError) return res.status(400).json({ error: error.message });
  if ((error as any)?.code === "23505" || (error as any)?.cause?.code === "23505") {
    return res.status(409).json({ error: "This additional move already exists. Refresh the configuration." });
  }
  console.error("[Promotion additional moves]", error);
  return res.status(500).json({ error: "Unable to access additional promotion moves." });
}
export const promotionAdditionalMovesController = {
  async list(_req: Request, res: Response) {
    try { res.json(await service.configurations()); } catch (error) { failure(res, error); }
  },
  async create(req: Request, res: Response) {
    const parsed = input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Choose valid source and destination company ranks." });
    try {
      const row = await service.create(parsed.data.sourceRankUuid, parsed.data.targetRankUuid,
        req.user?.id != null ? String(req.user.id) : null);
      return res.status(201).json(row);
    } catch (error) { failure(res, error); }
  },
  async remove(req: Request, res: Response) {
    if (!z.string().uuid().safeParse(req.params.moveUuid).success) return res.status(400).json({ error: "Invalid additional move." });
    try {
      const removed = await service.remove(req.params.moveUuid, req.user?.id != null ? String(req.user.id) : null);
      return removed ? res.json({ success: true }) : res.status(404).json({ error: "Additional move not found." });
    } catch (error) { failure(res, error); }
  },
};
