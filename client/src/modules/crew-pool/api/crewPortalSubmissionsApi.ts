import { apiRequest } from '@/lib/queryClient';
import type { ApproveSubmissionResult, OfficeCrewSubmissionList } from '@shared/v2/crew-app/types';
import type { CrewSubmissionStatus } from '@shared/v2/crew-app/sections';

const BASE = '/api/v2/crew-app-review/submissions';

export interface SubmissionFilters {
  status: CrewSubmissionStatus;
  section: string;
  search: string;
  page: number;
}

/** A refused request with the server's message, e.g. code "record_changed". */
export class SubmissionError extends Error {
  constructor(message: string, public readonly code?: string) {
    super(message);
  }
}

/** apiRequest reports errors as "409: {json}". */
async function call(method: string, url: string, body?: unknown): Promise<Response> {
  try {
    return await apiRequest(method, url, body);
  } catch (error) {
    const text = error instanceof Error ? error.message : '';
    let answer: { error?: string; message?: string } = {};
    try { answer = JSON.parse(text.slice(text.indexOf('{'))); } catch { /* not a JSON answer */ }
    throw new SubmissionError(answer.message || 'Something went wrong. Please try again.', answer.error);
  }
}

export const crewPortalSubmissionsApi = {
  async list({ status, section, search, page }: SubmissionFilters): Promise<OfficeCrewSubmissionList> {
    const params = new URLSearchParams({ status, page: String(page) });
    if (section) params.set('section', section);
    if (search) params.set('search', search);
    return (await call('GET', `${BASE}?${params}`)).json();
  },

  async approve(pendingUuid: string, overwriteOfficeChanges: boolean): Promise<ApproveSubmissionResult> {
    const res = await call('POST', `${BASE}/${pendingUuid}/approve`, { overwriteOfficeChanges });
    return (await res.json()).data;
  },

  async reject(pendingUuid: string, reason: string): Promise<void> {
    await call('POST', `${BASE}/${pendingUuid}/reject`, { reason });
  },

  async file(pendingUuid: string, fileUuid: string): Promise<Blob> {
    return (await call('GET', `${BASE}/${pendingUuid}/files/${fileUuid}`)).blob();
  },
};
