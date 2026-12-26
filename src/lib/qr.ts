/**
 * QR service for AskariPulse gate codes.
 *
 * Pure domain logic lives here so it can be unit-tested with Vitest.
 * Rendering helpers use the `qrcode` package (optional dependency).
 */

/** Alphabet without ambiguous characters (no I, O, 0, 1). */
export const GATE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Default gate code length (12 characters). */
export const GATE_CODE_LENGTH = 12;

/** Payload version prefix (SPEC.md section 8). */
export const QR_PAYLOAD_VERSION = "AP1";

export function generateGateCode(length = GATE_CODE_LENGTH): string {
  const chars = GATE_CODE_ALPHABET;
  let code = "";
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  for (let i = 0; i < length; i += 1) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

export function makePayload(gateCode: string): string {
  return `${QR_PAYLOAD_VERSION}|${gateCode}`;
}

export interface ParsedPayload {
  version: string;
  gateCode: string;
}

/**
 * Parse and validate a QR payload.
 * Returns null when the payload is unknown/invalid (old version, bad shape, etc.).
 */
export function parsePayload(payload: string): ParsedPayload | null {
  if (typeof payload !== "string") return null;
  const trimmed = payload.trim();
  const parts = trimmed.split("|");
  if (parts.length !== 2) return null;
  const [version, gateCode] = parts;
  if (version !== QR_PAYLOAD_VERSION) return null;
  if (!gateCode || gateCode.length !== GATE_CODE_LENGTH) return null;
  // Every character must be in the unambiguous alphabet.
  for (const ch of gateCode) {
    if (!GATE_CODE_ALPHABET.includes(ch)) return null;
  }
  return { version, gateCode };
}

/** True if a gate code uses only the allowed alphabet and the right length. */
export function isValidGateCode(code: string): boolean {
  if (typeof code !== "string" || code.length !== GATE_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!GATE_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

/**
 * Render a QR code payload to a data URL (PNG) using the `qrcode` package.
 * Kept async and lazy so pure tests do not need the dependency.
 */
export async function renderQrDataUrl(payload: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(payload, { width: 512, margin: 2 });
}

export async function renderQrSvg(payload: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toString(payload, { type: "svg" });
}
