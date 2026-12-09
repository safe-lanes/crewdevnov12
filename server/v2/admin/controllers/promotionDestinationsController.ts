import type { Request, Response } from "express";
import { z } from "zod";
import { promotionDestinationsService as service, DestinationError } from "../../promotions/services/promotionDestinationsService";

const input = z.object({ primaryRankUuid: z.string().uuid(), secondaryRankUuid: z.string().uuid().nullable().default(null) }).strict();
const failure = (res: Response, error: unknown) => {
  if (error instanceof DestinationError) return res.status(400).json({ error: error.message });
  if ((error as any)?.code === "23505") return res.status(409).json({ error: "Promotion configuration changed. Refresh and try again." });
  console.error("[Promotion destinations]", error);
  return res.status(500).json({ error: "Unable to access promotion destinations." });
};
export const promotionDestinationsController = {
  async list(_req: Request, res: Response) {
    try { res.json(await service.configurations()); } catch (error) { failure(res, error); }
  },
  async catalog(_req: Request, res: Response) {
    try { res.json(await service.catalog()); } catch (error) { failure(res, error); }
  },
  async save(req: Request, res: Response) {
    const result = input.safeParse(req.body);
    if (!result.success || !z.string().uuid().safeParse(req.params.sourceRankUuid).success) {
      return res.status(400).json({ error: "Invalid promotion destination configuration." });
    }
    try {
      await service.save(req.params.sourceRankUuid, result.data.primaryRankUuid, result.data.secondaryRankUuid,
        req.user?.id != null ? String(req.user.id) : null);
      res.json({ success: true });
    } catch (error) { failure(res, error); }
  },
  async remove(req: Request, res: Response) {
    if (!z.string().uuid().safeParse(req.params.sourceRankUuid).success) return res.status(400).json({ error: "Invalid source rank." });
    try {
      await service.remove(req.params.sourceRankUuid, req.user?.id != null ? String(req.user.id) : null);
      res.json({ success: true });
    } catch (error) { failure(res, error); }
  },
};
