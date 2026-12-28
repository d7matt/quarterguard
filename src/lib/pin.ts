/**
 * Guard PIN hashing (PBKDF2-SHA256, 100,000 iterations) with backward-compatible
 * verification for legacy SHA-256 hashes, plus shared 5-attempt lockout helpers.
 */

import { sha256Hex } from "./hash";

export const PIN_PBKDF2_ITERATIONS = 100_000;
export const PIN_PBKDF2_PREFIX = "pbkdf2$";
export const PIN_MAX_WRONG_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 60 * 1000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function derivePbkdf2Hex(pin: string, salt: string, iterations: number): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: enc.encode(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

/** Hash a 4-digit guard PIN using PBKDF2-SHA256 (100,000 iterations). */
export async function hashGuardPin(
  pin: string,
  salt?: string,
): Promise<{ pinSalt: string; pinHash: string }> {
  const pinSalt = salt && salt.length > 0 ? salt : generateSaltHex();
  const derivedHex = await derivePbkdf2Hex(pin, pinSalt, PIN_PBKDF2_ITERATIONS);
  return {
    pinSalt,
    pinHash: `${PIN_PBKDF2_PREFIX}${PIN_PBKDF2_ITERATIONS}$${derivedHex}`,
  };
}

/**
 * Verify a 4-digit guard PIN against stored pinSalt/pinHash.
 * Supports both new PBKDF2 hashes (`pbkdf2$<iter>$<hex>`) and legacy SHA-256 hashes.
 */
export async function verifyPinHash(
  pin: string,
  pinSalt: string,
  pinHash: string,
): Promise<boolean> {
  if (!pin || pin.length !== 4 || !/^\d{4}$/.test(pin)) return false;
  if (!pinHash || pinHash.length === 0 || !pinSalt || pinSalt.length === 0) return false;
  try {
    if (pinHash.startsWith(PIN_PBKDF2_PREFIX)) {
      const parts = pinHash.split("$");
      if (parts.length !== 3) return false;
      const iterations = Number.parseInt(parts[1], 10);
      const expectedHex = parts[2];
      if (!Number.isFinite(iterations) || iterations <= 0 || !expectedHex) return false;
      const actualHex = await derivePbkdf2Hex(pin, pinSalt, iterations);
      return constantTimeEqual(actualHex, expectedHex);
    }
    // Backward-compatible legacy SHA-256 check
    const expected = await sha256Hex(`${pin}|${pinSalt}`);
    return constantTimeEqual(expected, pinHash);
  } catch {
    return false;
  }
}

// --- Shared 5-attempt lockout helpers (persisted per guard in localStorage) ---

function pinStorageKey(guardId: string, suffix: string): string {
  return `askaripulse:pin:${guardId}:${suffix}`;
}

export function getPinWrongCount(guardId: string): number {
  if (typeof localStorage === "undefined") return 0;
  try {
    return Number.parseInt(localStorage.getItem(pinStorageKey(guardId, "wrongCount")) ?? "0", 10) || 0;
  } catch {
    return 0;
  }
}

export function setPinWrongCount(guardId: string, count: number): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (count <= 0) {
      localStorage.removeItem(pinStorageKey(guardId, "wrongCount"));
    } else {
      localStorage.setItem(pinStorageKey(guardId, "wrongCount"), String(count));
    }
  } catch {}
}

export function getPinLockoutUntil(guardId: string): number {
  if (typeof localStorage === "undefined") return 0;
  try {
    return Number.parseInt(localStorage.getItem(pinStorageKey(guardId, "lockoutUntil")) ?? "0", 10) || 0;
  } catch {
    return 0;
  }
}

export function setPinLockoutUntil(guardId: string, untilMs: number | null): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (untilMs === null) {
      localStorage.removeItem(pinStorageKey(guardId, "lockoutUntil"));
    } else {
      localStorage.setItem(pinStorageKey(guardId, "lockoutUntil"), String(untilMs));
    }
  } catch {}
}

export function getPinLockoutRemainingSec(guardId: string): number {
  const until = getPinLockoutUntil(guardId);
  if (until <= Date.now()) return 0;
  return Math.ceil((until - Date.now()) / 1000);
}

export function recordFailedPinAttempt(guardId: string): {
  wrongCount: number;
  lockedUntil: number | null;
} {
  const wrongCount = getPinWrongCount(guardId) + 1;
  setPinWrongCount(guardId, wrongCount);
  if (wrongCount >= PIN_MAX_WRONG_ATTEMPTS) {
    const lockedUntil = Date.now() + PIN_LOCKOUT_MS;
    setPinLockoutUntil(guardId, lockedUntil);
    return { wrongCount, lockedUntil };
  }
  return { wrongCount, lockedUntil: null };
}

export function clearPinAttempts(guardId: string): void {
  setPinWrongCount(guardId, 0);
  setPinLockoutUntil(guardId, null);
}
