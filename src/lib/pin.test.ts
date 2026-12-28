import { describe, expect, it, beforeEach } from "vitest";
import { sha256Hex } from "./hash";
import {
  PIN_MAX_WRONG_ATTEMPTS,
  PIN_PBKDF2_PREFIX,
  clearPinAttempts,
  getPinLockoutRemainingSec,
  hashGuardPin,
  recordFailedPinAttempt,
  verifyPinHash,
} from "./pin";

describe("guard PIN hashing & lockout (V4.7.0)", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
  });

  it("hashes PINs with PBKDF2-SHA256 (100,000 iterations) and verifies correctly", async () => {
    const { pinSalt, pinHash } = await hashGuardPin("4821");
    expect(pinHash.startsWith(`${PIN_PBKDF2_PREFIX}100000$`)).toBe(true);
    expect(await verifyPinHash("4821", pinSalt, pinHash)).toBe(true);
    expect(await verifyPinHash("1234", pinSalt, pinHash)).toBe(false);
    expect(await verifyPinHash("48", pinSalt, pinHash)).toBe(false);
  });

  it("stays backward-compatible with legacy SHA-256 hashes", async () => {
    const salt = "legacy-salt";
    const legacyHash = await sha256Hex(`2580|${salt}`);
    expect(await verifyPinHash("2580", salt, legacyHash)).toBe(true);
    expect(await verifyPinHash("9999", salt, legacyHash)).toBe(false);
  });

  it("locks out after 5 wrong attempts and clears on success", () => {
    const guardId = "guard-lock-1";
    for (let i = 1; i < PIN_MAX_WRONG_ATTEMPTS; i += 1) {
      const res = recordFailedPinAttempt(guardId);
      expect(res.wrongCount).toBe(i);
      expect(res.lockedUntil).toBeNull();
    }
    const fifth = recordFailedPinAttempt(guardId);
    expect(fifth.wrongCount).toBe(PIN_MAX_WRONG_ATTEMPTS);
    expect(fifth.lockedUntil).not.toBeNull();
    expect(getPinLockoutRemainingSec(guardId)).toBeGreaterThan(0);

    clearPinAttempts(guardId);
    expect(getPinLockoutRemainingSec(guardId)).toBe(0);
  });
});
