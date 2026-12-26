import { describe, expect, it } from "vitest";
import {
  GATE_CODE_ALPHABET,
  GATE_CODE_LENGTH,
  generateGateCode,
  makePayload,
  parsePayload,
  isValidGateCode,
} from "./qr";

describe("qr service", () => {
  it("generates codes of the right length using the unambiguous alphabet", () => {
    for (let i = 0; i < 1000; i += 1) {
      const code = generateGateCode();
      expect(code.length).toBe(GATE_CODE_LENGTH);
      for (const ch of code) {
        expect(GATE_CODE_ALPHABET).toContain(ch);
      }
    }
  });

  it("generates unique codes", () => {
    const set = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      set.add(generateGateCode());
    }
    expect(set.size).toBe(1000);
  });

  it("round-trips payload", () => {
    const code = generateGateCode();
    const payload = makePayload(code);
    const parsed = parsePayload(payload);
    expect(parsed).not.toBeNull();
    expect(parsed?.gateCode).toBe(code);
    expect(parsed?.version).toBe("AP1");
  });

  it("rejects invalid and old payloads", () => {
    expect(parsePayload("AP0|ABCDEFGHIJKL")).toBeNull();
    expect(parsePayload("garbage")).toBeNull();
    expect(parsePayload("AP1|short")).toBeNull();
    expect(parsePayload("AP1|HAS0INVALID")).toBeNull();
    // old code no longer resolves if regenerated: simulate by checking mismatch
    const oldCode = generateGateCode();
    const newCode = generateGateCode();
    expect(oldCode).not.toBe(newCode);
  });

  it("validates gate codes", () => {
    expect(isValidGateCode(generateGateCode())).toBe(true);
    expect(isValidGateCode("I0O1BAD")).toBe(false);
  });
});