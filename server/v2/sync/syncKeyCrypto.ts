// Encryption of the ship API key the office keeps in sync_ships.api_key (G23).
//
// The office has to be able to hand the SAME key out again in a provisioning
// file (Technical's no-paste flow), so the key cannot be only a hash. It is
// stored encrypted instead of in clear text:
//
//   enc:v1:<iv>:<auth tag>:<ciphertext>      (AES-256-GCM, each part base64url)
//
// The key is derived (scrypt) from SYNC_KEY_ENCRYPTION_SECRET. Whoever can read
// the database but not that secret cannot read the keys. A value without the
// prefix is a legacy clear-text key (written before this existed): it is still
// read, and encryptLegacyShipKeys() replaces it.
//
// The protocol never needs the clear key: ships are authenticated by the hash.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

export const KEY_PREFIX = "enc:v1:";
const SALT = "sail-sync-ship-key-v1";
const MIN_SECRET_LENGTH = 16;
// Used ONLY when NODE_ENV=development and no secret is set, so a developer's
// machine works without setup. Never a production fallback.
const DEV_ONLY_SECRET = "development-only-sync-key-secret";

export class SyncKeySecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncKeySecretError";
  }
}

let derived: { secret: string; key: Buffer } | null = null;
let warnedDev = false;

function secretFromEnv(): string {
  const env = (process.env.SYNC_KEY_ENCRYPTION_SECRET ?? "").trim();
  if (env) {
    if (env.length < MIN_SECRET_LENGTH) {
      throw new SyncKeySecretError(`SYNC_KEY_ENCRYPTION_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
    }
    return env;
  }
  if (process.env.NODE_ENV === "development") {
    if (!warnedDev) {
      warnedDev = true;
      console.warn("[Sync] SYNC_KEY_ENCRYPTION_SECRET is not set: using a development-only secret. Set it before production.");
    }
    return DEV_ONLY_SECRET;
  }
  throw new SyncKeySecretError(
    "SYNC_KEY_ENCRYPTION_SECRET is not set. Ship keys are stored encrypted; set a secret of at least " +
      `${MIN_SECRET_LENGTH} characters in the office environment.`,
  );
}

function aesKey(): Buffer {
  const secret = secretFromEnv();
  if (!derived || derived.secret !== secret) derived = { secret, key: scryptSync(secret, SALT, 32) };
  return derived.key;
}

export const isEncryptedKey = (stored: string): boolean => stored.startsWith(KEY_PREFIX);

export function encryptApiKey(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${KEY_PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${body.toString("base64url")}`;
}

// Throws when the value is encrypted and the secret is missing or wrong (the
// GCM tag does not verify). A legacy clear-text value is returned as it is.
export function decryptApiKey(stored: string): string {
  if (!isEncryptedKey(stored)) return stored;
  const parts = stored.slice(KEY_PREFIX.length).split(":");
  if (parts.length !== 3) throw new SyncKeySecretError("A stored ship key is not in the expected format.");
  const [iv, tag, body] = parts.map((p) => Buffer.from(p, "base64url"));
  try {
    const decipher = createDecipheriv("aes-256-gcm", aesKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch (err) {
    if (err instanceof SyncKeySecretError) throw err;
    throw new SyncKeySecretError("A stored ship key could not be decrypted: SYNC_KEY_ENCRYPTION_SECRET is wrong or has changed.");
  }
}

// Test hook.
export function resetSyncKeyCryptoCache(): void {
  derived = null;
  warnedDev = false;
}
