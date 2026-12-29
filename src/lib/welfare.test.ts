import { describe, it, expect, beforeEach } from "vitest";
import {
  WELFARE_SCHEDULE_TIMES,
  WELFARE_SUPPRESS_MS,
  getLastWelfareAnswerUtc,
  isWithinNightWelfareWindow,
  setLastWelfareAnswerUtc,
  shouldPromptWelfareCheck,
} from "./welfare";

describe("Night Welfare Schedule (V4.9.0 Pass 2)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("uses a real 90-minute suppression interval and 4 scheduled night prompts", () => {
    expect(WELFARE_SUPPRESS_MS).toBe(90 * 60 * 1000);
    expect(WELFARE_SCHEDULE_TIMES.map((s) => s.label)).toEqual([
      "23:30",
      "01:00",
      "02:30",
      "04:00",
    ]);
  });

  it("uses Africa/Kampala (UTC+3) hours for the 23:00-04:30 welfare window", () => {
    // 20:30 UTC === 23:30 EAT (inside window)
    expect(isWithinNightWelfareWindow(new Date("2026-12-29T20:30:00.000Z"))).toBe(true);
    // 01:15 UTC === 04:15 EAT (inside window)
    expect(isWithinNightWelfareWindow(new Date("2026-12-29T01:15:00.000Z"))).toBe(true);
    // 01:45 UTC === 04:45 EAT (outside window)
    expect(isWithinNightWelfareWindow(new Date("2026-12-29T01:45:00.000Z"))).toBe(false);
    // 10:00 UTC === 13:00 EAT (outside window)
    expect(isWithinNightWelfareWindow(new Date("2026-12-29T10:00:00.000Z"))).toBe(false);
  });

  it("suppresses prompts for 90 minutes after answering 'I am awake'", async () => {
    const answeredAt = "2026-12-29T20:30:00.000Z"; // 23:30 EAT
    await setLastWelfareAnswerUtc("guard-1", answeredAt);
    expect(await getLastWelfareAnswerUtc("guard-1")).toBe(answeredAt);

    // 10 minutes later: suppressed
    expect(shouldPromptWelfareCheck(new Date("2026-12-29T20:40:00.000Z"), answeredAt)).toBe(false);
    // 89 minutes later: still suppressed
    expect(shouldPromptWelfareCheck(new Date("2026-12-29T21:59:00.000Z"), answeredAt)).toBe(false);
    // 90 minutes later (01:00 EAT): prompt again
    expect(shouldPromptWelfareCheck(new Date("2026-12-29T22:00:00.000Z"), answeredAt)).toBe(true);
  });
});
