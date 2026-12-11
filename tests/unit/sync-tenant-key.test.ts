// The ship key is kept in clear text, as in the Technical project (review of 10 Dec 2026, Step 8):
// no encryption and no server setting. These tests pin that down.

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { keyMatchesMaster } from "../../server/v2/sync/syncTenant";

describe("keyMatchesMaster (master table key, clear text)", () => {
  it("accepts the stored key", () => {
    expect(keyMatchesMaster("abc-123_KEY", "abc-123_KEY")).toBe(true);
  });

  it("refuses a different key, also one that differs only by length or case", () => {
    expect(keyMatchesMaster("abc-123_KEY", "abc-123_KEY2")).toBe(false);
    expect(keyMatchesMaster("abc-123_KEY", "abc-123_key")).toBe(false);
    expect(keyMatchesMaster("abc-123_KEY", "abc")).toBe(false);
  });

  it("refuses an empty presented key and a ship with no stored key", () => {
    expect(keyMatchesMaster("abc-123_KEY", "")).toBe(false);
    expect(keyMatchesMaster(null, "abc-123_KEY")).toBe(false);
    expect(keyMatchesMaster("", "")).toBe(false);
  });

  it("does not treat an old encrypted value as a key that anybody can present by accident", () => {
    // A row converted wrongly would still hold the enc:v1 text; only that exact text would match,
    // and no ship holds it. The conversion script (scripts/decrypt-ship-keys.ts) replaces such rows.
    expect(keyMatchesMaster("enc:v1:aaa:bbb:ccc", "the-real-key")).toBe(false);
  });
});

describe("no ship-key encryption and no extra server setting", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|mjs)$/.test(name)) files.push(p);
    }
  };
  walk(join(__dirname, "../../server"));

  it("scans the server folder", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("nothing under server/ mentions SYNC_KEY_ENCRYPTION_SECRET or the old crypto helper", () => {
    const hits = files.filter((f) => /SYNC_KEY_ENCRYPTION_SECRET|syncKeyCrypto|encryptApiKey|decryptApiKey/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
