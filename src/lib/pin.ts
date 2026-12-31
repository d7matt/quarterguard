/**
 * Guard PIN hashing (PBKDF2-SHA256, 100,000 iterations) only.
 * Legacy SHA-256 hashes are rejected for security.
 */

export const PIN_PBKDF2_ITERATIONS = 100_000;
export const PIN_PBKDF2_PREFIX = "pbkdf2_sha256$";
export const PIN_MAX_WRONG_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 5 * 60 * 1000;
export const PIN_LOCKOUT_LEVEL_1_MS = 5 * 60 * 1000; // 5m
export const PIN_LOCKOUT_LEVEL_2_MS = 30 * 60 * 1000; // 30m
export const PIN_LOCKOUT_LEVEL_3_MS = 4 * 60 * 60 * 1000; // 4h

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
 * Only PBKDF2-SHA256 hashes (`pbkdf2_sha256$<iter>$<hex>` or legacy local `pbkdf2$<iter>$<hex>`) are accepted.
 */
export async function verifyPinHash(
  pin: string,
  pinSalt: string,
  pinHash: string,
): Promise<boolean> {
  if (!pin || pin.length !== 4 || !/^\d{4}$/.test(pin)) return false;
  if (!pinHash || pinHash.length === 0 || !pinSalt || pinSalt.length === 0) return false;
  if (!pinHash.startsWith(PIN_PBKDF2_PREFIX) && !pinHash.startsWith("pbkdf2$")) return false;
  try {
    const parts = pinHash.split("$");
    if (parts.length !== 3) return false;
    const iterations = Number.parseInt(parts[1], 10);
    const expectedHex = parts[2];
    if (!Number.isFinite(iterations) || iterations <= 0 || !expectedHex) return false;
    const actualHex = await derivePbkdf2Hex(pin, pinSalt, iterations);
    return constantTimeEqual(actualHex, expectedHex);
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
  const remainingMs = until - Date.now();
  // Convert to human-readable duration, ensuring we never say "60 seconds"
  if (remainingMs >= 60 * 1000) {
    // 30 seconds or more — show minutes
    return Math.ceil(remainingMs / (60 * 1000));
  }
  // Less than 30 seconds — show seconds, but never "60 seconds"
  const secs = Math.ceil(remainingMs / 1000);
  return secs >= 60 ? 59 : secs;  // Cap at 59 to avoid "60 seconds"
}

export function getEscalatingLockoutMs(wrongCount: number): number | null {
  if (wrongCount >= 15) return PIN_LOCKOUT_LEVEL_3_MS;
  if (wrongCount >= 10) return PIN_LOCKOUT_LEVEL_2_MS;
  if (wrongCount >= PIN_MAX_WRONG_ATTEMPTS) return PIN_LOCKOUT_LEVEL_1_MS;
  return null;
}

export function formatLockoutDuration(ms: number): string {
  if (ms >= 60 * 60 * 1000) return `${Math.round(ms / (60 * 60 * 1000))} hours`;
  if (ms >= 60 * 1000) return `${Math.round(ms / (60 * 1000))} minutes`;
  // For very short durations, show seconds but avoid "60 seconds"
  const secs = Math.ceil(ms / 1000);
  if (secs >= 60) {
    // Should not happen given the above conditions, but fallback to minutes
    return `${Math.round(ms / (60 * 1000))} minutes`;
  }
  return `${secs} seconds`;
}

export function recordFailedPinAttempt(guardId: string): {
  wrongCount: number;
  lockedUntil: number | null;
  lockoutMs: number | null;
} {
  const wrongCount = getPinWrongCount(guardId) + 1;
  setPinWrongCount(guardId, wrongCount);
  const lockoutMs = getEscalatingLockoutMs(wrongCount);
  if (lockoutMs !== null && wrongCount % PIN_MAX_WRONG_ATTEMPTS === 0) {
    const lockedUntil = Date.now() + lockoutMs;
    setPinLockoutUntil(guardId, lockedUntil);
    return { wrongCount, lockedUntil, lockoutMs };
  }
  const existingUntil = getPinLockoutUntil(guardId);
  if (lockoutMs !== null && existingUntil <= Date.now()) {
    const lockedUntil = Date.now() + lockoutMs;
    setPinLockoutUntil(guardId, lockedUntil);
    return { wrongCount, lockedUntil, lockoutMs };
  }
  return { wrongCount, lockedUntil: null, lockoutMs: null };
}

export function clearPinAttempts(guardId: string): void {
  setPinWrongCount(guardId, 0);
  setPinLockoutUntil(guardId, null);
}
