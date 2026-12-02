// The ship's HTTP client to the office (SYN-10).
//
// - Every call sends the ship's instance id and API key as headers. The key is
//   never logged and never put in an error message.
// - Timeout floor 60 000 ms: a ship on a satellite link needs time, and a timeout
//   that is too short makes a slow-but-working call look like a failure and gets
//   it retried for ever. A smaller configured value is raised to the floor.
// - Network errors, timeouts, 5xx, 408 and 429 are retried 3 times, after 5 s, 15 s
//   and 45 s. Other 4xx answers are not: a wrong key or a bad body will not get
//   better by asking again.
// - All four protocol calls are safe to repeat: push and complete are idempotent,
//   pull is read-only, and a repeated initiate only opens one more empty batch.

export const MIN_TIMEOUT_MS = 60_000;
export const RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const;

export const clampTimeout = (ms: number): number =>
  Number.isFinite(ms) ? Math.max(MIN_TIMEOUT_MS, Math.trunc(ms)) : MIN_TIMEOUT_MS;

export class ShoreError extends Error {
  constructor(message: string, public readonly status: number | null, public readonly retryable: boolean) {
    super(message);
    this.name = "ShoreError";
  }
}

export interface ShoreClient {
  post<T = any>(path: string, body: unknown): Promise<T>;
}

export interface ShoreClientOptions {
  baseUrl: string;
  instanceId: string;
  apiKey: string;
  timeoutMs: number;
  // Test seams.
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  retryDelaysMs?: readonly number[];
}

const retryableStatus = (status: number) => status >= 500 || status === 408 || status === 429;

export function createShoreClient(opts: ShoreClientOptions): ShoreClient {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  const timeoutMs = clampTimeout(opts.timeoutMs);
  const base = opts.baseUrl.replace(/\/+$/, "");

  async function once(path: string, payload: string): Promise<any> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await doFetch(`${base}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sync-Instance-Id": opts.instanceId,
          "X-Sync-Api-Key": opts.apiKey,
        },
        body: payload,
        signal: ctl.signal,
      });
      let text = "";
      try { text = await res.text(); } catch { /* body lost: treated below */ }
      if (res.ok) {
        try { return text ? JSON.parse(text) : {}; }
        catch { throw new ShoreError(`The office sent an unreadable answer to ${path}.`, res.status, true); }
      }
      let detail = "";
      try { detail = JSON.parse(text)?.error ?? ""; } catch { /* not JSON */ }
      const why = res.status === 401 ? "the office does not accept this ship's key" : detail || `HTTP ${res.status}`;
      throw new ShoreError(`${path}: ${why}`, res.status, retryableStatus(res.status));
    } catch (err: any) {
      if (err instanceof ShoreError) throw err;
      const timedOut = err?.name === "AbortError";
      throw new ShoreError(
        `${path}: ${timedOut ? `no answer within ${Math.round(timeoutMs / 1000)}s` : `cannot reach the office (${err?.cause?.code ?? err?.message ?? err})`}`,
        null,
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async post(path, body) {
      const payload = JSON.stringify(body ?? {});
      let last: ShoreError | undefined;
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
          return await once(path, payload);
        } catch (err) {
          last = err as ShoreError;
          if (!last.retryable || attempt === delays.length) throw last;
          await sleep(delays[attempt]);
        }
      }
      throw last!; // unreachable
    },
  };
}
