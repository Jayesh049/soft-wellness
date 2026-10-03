import { generateSecret, generateURI, verifySync } from "otplib";
import QRCode from "qrcode";

export function generateTotpSecret(): string {
  return generateSecret();
}

/**
 * Check a six-digit code. Accepts the current 30-second step and one step
 * either side (clock skew). Returns the time step that matched so the caller
 * can refuse a replay (a step at or before the last accepted one), or null.
 */
export function verifyTotpStep(secret: string, code: string): number | null {
  const normalized = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(normalized)) return null;
  const result = verifySync({ secret, token: normalized, epochTolerance: 30 }) as { valid: boolean; timeStep?: number };
  return result.valid && typeof result.timeStep === "number" ? result.timeStep : null;
}

/** Back-compat boolean form. Prefer verifyTotpStep, which enables replay protection. */
export function verifyTotpCode(secret: string, code: string): boolean {
  return verifyTotpStep(secret, code) !== null;
}

export function totpOtpauthUrl(email: string, secret: string): string {
  return generateURI({
    issuer: "Agents Assemble Platform",
    label: email,
    secret,
  });
}

export async function totpQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl);
}
