/**
 * Authenticated encryption for small secrets at rest (TOTP seeds).
 *
 * AES-256-GCM with a random 96-bit IV per value. Stored form:
 *   v1:<base64(iv | tag | ciphertext)>
 * The key comes from TOTP_ENCRYPTION_KEY (32 bytes as 64 hex characters or
 * base64). Without it the key is derived from JWT_SECRET with HKDF, so a
 * deployment that has not set the dedicated key still never stores a seed in
 * plain text; the boot check warns about that fallback in production.
 *
 * A value without the v1: prefix is a seed stored before encryption existed;
 * openSecret returns it as is and callers re-seal it on next use.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const PREFIX = "v1:";

function dedicatedKey(): Buffer | null {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOTP_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).");
  return key;
}

function derivedKey(): Buffer | null {
  const secret = process.env.JWT_SECRET?.trim() || process.env.PLATFORM_JWT_SECRET?.trim();
  if (!secret) return null;
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.alloc(0), Buffer.from("soft-wellness/totp-seed/v1"), 32));
}

/** The key new values are sealed with. */
function keyFromEnv(): Buffer {
  const key = dedicatedKey() ?? derivedKey();
  if (!key) throw new Error("No key for secret encryption: set TOTP_ENCRYPTION_KEY or JWT_SECRET.");
  return key;
}

/**
 * Keys a stored value may have been sealed with, current first. A deployment
 * that adds TOTP_ENCRYPTION_KEY later still reads seeds sealed with the key
 * derived from JWT_SECRET; callers re-seal them with the new key on next use.
 */
function readableKeys(): Buffer[] {
  return [dedicatedKey(), derivedKey()].filter((k): k is Buffer => k !== null);
}

function openWith(key: Buffer, value: string): string {
  const raw = Buffer.from(value.slice(PREFIX.length), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

/** True when the value is sealed and opens with the key new values are sealed with. */
export function sealedWithCurrentKey(value: string): boolean {
  if (!isSealed(value)) return false;
  try {
    openWith(keyFromEnv(), value);
    return true;
  } catch {
    return false;
  }
}

export function isSealed(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFromEnv(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

/** The plain secret. Throws when a sealed value was tampered with or the key changed. */
export function openSecret(stored: string): string {
  if (!isSealed(stored)) return stored;
  const buf = Buffer.from(stored.slice(PREFIX.length), "base64");
  if (buf.length < 12 + 16 + 1) throw new Error("Sealed secret is truncated.");
  const keys = readableKeys();
  if (keys.length === 0) throw new Error("No key for secret encryption: set TOTP_ENCRYPTION_KEY or JWT_SECRET.");
  for (const key of keys) {
    try {
      return openWith(key, stored);
    } catch {
      /* try the next key */
    }
  }
  throw new Error("Sealed secret does not open with any configured key.");
}
