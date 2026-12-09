import { describe, expect, it, vi } from 'vitest';
import { crewPersonalDetails } from '../../shared/v2/crew-pool/schema';

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock('../../server/v2/db', () => ({ getDb }));
import { VesselPlanningRepository } from '../../server/v2/vessel/repositories/vesselPlanningRepository';

describe('vessel crew-list current Manning Agent', () => {
  it('reads current personal details for both live and archived rows, preserving assignments and attachment counts', async () => {
    let selected: Record<string, unknown> | undefined;
    const rows = [
      { planning: { planUuid: 'live', crewUuid: 'crew-1', rank: 'Master', isArchived: false },
        manningAgent: 'Current agent', crewFirstName: 'Live' },
      { planning: { planUuid: 'archived', crewUuid: 'crew-1', rank: 'Master', isArchived: true },
        manningAgent: 'Current agent', crewFirstName: 'Archived' },
      { planning: { planUuid: 'no-agent', crewUuid: 'crew-2', rank: 'Bosun', isArchived: false },
        manningAgent: null, crewFirstName: 'Unassigned' },
    ];
    const leftJoin = vi.fn();
    const planningQuery = {
      from: vi.fn().mockReturnThis(),
      leftJoin,
      where: vi.fn().mockResolvedValue(rows),
    };
    leftJoin.mockReturnValue(planningQuery);
    const countsQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockResolvedValue([{ planUuid: 'archived', count: 2 }]),
    };
    const ranksQuery = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockResolvedValue([{ rank: 'Master' }, { rank: 'Bosun' }]),
    };
    const select = vi.fn()
      .mockImplementationOnce(fields => { selected = fields; return planningQuery; })
      .mockReturnValueOnce(countsQuery)
      .mockReturnValueOnce(ranksQuery);
    getDb.mockReturnValue({ select });
    const result = await new VesselPlanningRepository().findByVesselUuid('vessel-1');
    expect(selected?.manningAgent).toBe(crewPersonalDetails.manningAgent);
    expect(leftJoin.mock.calls.some(([table]) => table === crewPersonalDetails)).toBe(true);
    expect(result.find(row => row.planUuid === 'live')?.manningAgent).toBe('Current agent');
    expect(result.find(row => row.planUuid === 'archived')?.manningAgent).toBe('Current agent');
    expect(result.find(row => row.planUuid === 'archived')?.handoverAttachmentCount).toBe(2);
    expect(result.find(row => row.planUuid === 'no-agent')?.manningAgent).toBe('');
    expect(result).toHaveLength(3);
  });
});
