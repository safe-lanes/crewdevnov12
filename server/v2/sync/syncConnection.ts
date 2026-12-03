// "Test connection" for a ship (Phase A of the dashboard).
//
// One GET to the office's /api/sync/ping with the ship's own instance id and key. It
// opens no batch and changes nothing on either side. It answers the questions people ask
// first: can I reach the office, does it accept this ship's key, is that address really an
// office, and how far apart are the two clocks. Network problems come back as a result
// (connected: false), not as an error.

import { createShoreClient, ShoreError, type ShoreClient } from "./syncHttpClient";
import { getSyncSettings, type Queryable } from "./syncRepository";
import { getEffectiveInstanceId, isShipInstance } from "./syncRole";
import { SyncRequestError } from "./syncService";
import { validateShoreUrl } from "./provisioning";

export const PING_PATH = "/api/sync/ping";

export interface ConnectionResult {
  connected: boolean;
  message: string;
  latencyMs: number | null;
  shoreInstanceId: string | null;
  // Office clock minus this ship's clock, in ms (positive: the office is ahead).
  clockSkewMs: number | null;
}

const fail = (message: string, latencyMs: number | null = null): ConnectionResult =>
  ({ connected: false, message, latencyMs, shoreInstanceId: null, clockSkewMs: null });

export interface ConnectionDeps {
  makeClient?: (o: { baseUrl: string; instanceId: string; apiKey: string }) => ShoreClient;
  now?: () => Date;
}

export async function testConnection(db: Queryable, input: { shoreUrl?: unknown } = {}, deps: ConnectionDeps = {}): Promise<ConnectionResult> {
  let instanceId: string;
  try {
    instanceId = await getEffectiveInstanceId(db);
  } catch {
    throw new SyncRequestError(409, "This server has no sync instance id.");
  }
  if (!isShipInstance(instanceId)) throw new SyncRequestError(409, "Only a ship tests its connection to the office.");

  const settings = await getSyncSettings(db);
  const typed = String(input.shoreUrl ?? "").trim();
  const baseUrl = typed ? validateShoreUrl(typed) : settings.shoreUrl;
  if (!baseUrl) return fail("The office address is not set.");
  if (!settings.apiKey) return fail("This ship has no API key. Import the provisioning file made by the office.");

  const client = (deps.makeClient ?? ((o) => createShoreClient({ ...o, timeoutMs: 60_000 })))({ baseUrl, instanceId, apiKey: settings.apiKey });
  try {
    const r = await client.probe(PING_PATH);
    if (r.status === 200 && r.body?.shoreInstanceId) {
      const served = r.body.serverTime ? new Date(r.body.serverTime).getTime() : NaN;
      const skew = Number.isFinite(served) ? Math.round(served - (deps.now ?? (() => new Date()))().getTime()) : null;
      return {
        connected: true, latencyMs: r.latencyMs, shoreInstanceId: String(r.body.shoreInstanceId), clockSkewMs: skew,
        message: skew !== null && Math.abs(skew) > 5_000
          ? `Connected to ${r.body.shoreInstanceId}, but the clocks differ by ${Math.round(Math.abs(skew) / 1000)} seconds.`
          : `Connected to ${r.body.shoreInstanceId} (${r.latencyMs} ms).`,
      };
    }
    if (r.status === 401) return fail("The office answered, but does not accept this ship's key (the key is wrong, or the ship is switched off).", r.latencyMs);
    if (r.status === 403) return fail("That address is a ship, not the office.", r.latencyMs);
    if (r.status === 503) return fail("The office answered, but it has no sync instance id yet.", r.latencyMs);
    if (r.status === 404) return fail("That address answered, but it is not a sync office (or it is an older version).", r.latencyMs);
    return fail(`The office answered with an unexpected status (HTTP ${r.status}).`, r.latencyMs);
  } catch (err) {
    if (err instanceof ShoreError) return fail(`Cannot reach the office: ${err.message}.`);
    throw err;
  }
}
