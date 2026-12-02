import { AvailableRanksRepository } from "../repositories/availableRanksRepository";
import { applyAuditUser } from "../utils/auditUser";
import type { AdmAvailableRankV2, InsertAdmAvailableRankV2 } from "../../../../shared/v2/admin/types";
import { RankMasterRuleError, labelOrName, assertRankLabelAllowed, assertRankLabelNotReserved, assertRankCodeUnused, assertRankCodeUnchanged } from "./rankMasterRules";

const availableRanksRepo = new AvailableRanksRepository();

export { RankMasterRuleError };

async function prepareRankUpdate(existing: AdmAvailableRankV2, data: Partial<InsertAdmAvailableRankV2>) {
  const { rankId: requestedRankId, ...changes } = data;
  if (requestedRankId !== undefined) assertRankCodeUnchanged(existing.rankId, requestedRankId);
  if (data.label !== undefined) {
    const label = labelOrName(data.label, data.name ?? existing.name);
    if (label !== existing.label) {
      const allRanks = await availableRanksRepo.findAllIncludingDeleted();
      assertRankLabelAllowed(label, allRanks, existing.id);
      assertRankLabelNotReserved(label, allRanks, await availableRanksRepo.findRenameHistory(), existing.rankId);
    }
    changes.label = label;
  }
  return changes;
}

/**
 * TEMPORARY (Rank ID conversion, removed in Stage 9): a label change also updates saved rank
 * text everywhere and records rename history, in the same transaction as the Rank Master change.
 */
async function saveRankChanges(
  existing: AdmAvailableRankV2,
  changes: Partial<InsertAdmAvailableRankV2>,
): Promise<AdmAvailableRankV2 | undefined> {
  const audited = applyAuditUser(changes);
  if (changes.label === undefined || changes.label === existing.label || !existing.rankId?.trim()) {
    return availableRanksRepo.updateById(existing.id, audited);
  }
  const { rank, counts } = await availableRanksRepo.updateByIdWithRename(existing.id, audited, audited.updatedByUuid ?? null);
  if (counts && Object.keys(counts.refused ?? {}).length > 0) {
    console.warn(`[rank rename] ${existing.rankId}: some saved rows kept their earlier text (they still match the rank through rename history):`, counts.refused);
  }
  return rank;
}

export const availableRanksService = {
  async getAll(companyOnly?: boolean): Promise<AdmAvailableRankV2[]> {
    let ranks = await availableRanksRepo.findAll();
    if (companyOnly) {
      ranks = ranks.filter(r => r.applicableToCompany === true);
    }
    return ranks;
  },

  async getById(id: number): Promise<AdmAvailableRankV2> {
    const rank = await availableRanksRepo.findById(id);
    if (!rank) throw new Error(`Available rank not found: ${id}`);
    return rank;
  },

  async getByUuid(arUuid: string): Promise<AdmAvailableRankV2> {
    const rank = await availableRanksRepo.findByUuid(arUuid);
    if (!rank) throw new Error(`Available rank not found: ${arUuid}`);
    return rank;
  },

  async create(data: Omit<InsertAdmAvailableRankV2, "arUuid">): Promise<AdmAvailableRankV2> {
    const allRanks = await availableRanksRepo.findAllIncludingDeleted();
    const label = labelOrName(data.label, data.name);
    assertRankLabelAllowed(label, allRanks);
    assertRankLabelNotReserved(label, allRanks, await availableRanksRepo.findRenameHistory());

    let rankId = data.rankId;
    if (!rankId || !/^R\d{3,}$/.test(rankId)) {
      const existingRIds = allRanks
        .map(r => r.rankId)
        .filter((rid): rid is string => !!rid && /^R\d{3,}$/.test(rid))
        .map(rid => parseInt(rid.substring(1), 10));
      const maxRId = existingRIds.length > 0 ? Math.max(...existingRIds) : 23;
      rankId = `R${String(maxRId + 1).padStart(3, '0')}`;
    }
    else { assertRankCodeUnused(rankId, allRanks); }

    let sortOrder = data.sortOrder;
    if (sortOrder === undefined || sortOrder === null) {
      const maxSortOrder = allRanks.reduce((max, r) => Math.max(max, r.sortOrder ?? 0), 0);
      sortOrder = maxSortOrder + 1;
    }

    return availableRanksRepo.create(applyAuditUser({ ...data, label, rankId, sortOrder }, true));
  },

  async updateById(id: number, data: Partial<InsertAdmAvailableRankV2>): Promise<AdmAvailableRankV2> {
    const existing = await availableRanksRepo.findById(id);
    if (!existing) throw new Error(`Available rank not found: ${id}`);

    if (existing.isSystemRank && data.name && data.name !== existing.name) {
      throw new Error("Cannot change the name of a system rank. System ranks are protected.");
    }

    const changes = await prepareRankUpdate(existing, data);
    const result = await saveRankChanges(existing, changes);
    if (!result) throw new Error(`Available rank not found: ${id}`);
    return result;
  },

  async update(arUuid: string, data: Partial<InsertAdmAvailableRankV2>): Promise<AdmAvailableRankV2> {
    const existing = await availableRanksRepo.findByUuid(arUuid);
    if (!existing) throw new Error(`Available rank not found: ${arUuid}`);

    if (existing.isSystemRank && data.name && data.name !== existing.name) {
      throw new Error("Cannot change the name of a system rank. System ranks are protected.");
    }

    const changes = await prepareRankUpdate(existing, data);
    const result = await saveRankChanges(existing, changes);
    if (!result) throw new Error(`Available rank not found: ${arUuid}`);
    return result;
  },

  async deleteById(id: number): Promise<boolean> {
    const existing = await availableRanksRepo.findById(id);
    if (!existing) throw new Error(`Available rank not found: ${id}`);
    if (existing.isSystemRank) {
      throw new Error("Cannot delete a system rank. System ranks are protected and part of the starter pack.");
    }
    return availableRanksRepo.softDeleteById(id);
  },

  async delete(arUuid: string): Promise<boolean> {
    const existing = await availableRanksRepo.findByUuid(arUuid);
    if (!existing) throw new Error(`Available rank not found: ${arUuid}`);
    if (existing.isSystemRank) {
      throw new Error("Cannot delete a system rank. System ranks are protected and part of the starter pack.");
    }
    return availableRanksRepo.softDelete(arUuid);
  },

  async deleteAll(): Promise<boolean> {
    return availableRanksRepo.softDeleteAll();
  },

  async reorder(orders: { id: number; sortOrder: number }[], auditUserUuid: string | null = null): Promise<boolean> {
    return availableRanksRepo.updateSortOrders(orders, auditUserUuid);
  },
};
