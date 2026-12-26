import { describe, it, expect } from "vitest";
import { validateCheckInInput, isDuplicateCheckIn } from "./checkIn";
import type { Site, Guard, CheckInInput } from "../types/domain";

const sites: Site[] = [
  { id: "s1", name: "Site", clientName: "C", clientId: "c1", areaZone: "A", checkInIntervalMinutes: 30, gateCode: "AAAAAAAAAAAA", gateQrPayload: "AP1|AAAAAAAAAAAA", active: true, createdAt: "", updatedAt: "", schemaVersion: 1, revision: 1, lat: 0, lng: 0, geofenceRadiusMeters: 75, shiftStart: "18:00", shiftEnd: "06:00", expectedIntervalMinutes: 240 },
];
const guards: Guard[] = [
  { id: "g1", name: "Guard", badgeForceId: "B1", role: "GUARD", active: true, createdAt: "", updatedAt: "", schemaVersion: 1, pinSalt: "", pinHash: "" },
];

const base: CheckInInput = {
  siteId: "s1",
  guardId: "g1",
  timestampUtc: new Date().toISOString(),
  status: "ALL_CLEAR",
  locationMethod: "GPS",
  gps: { lat: 0.3, lng: 32.5, accuracyMeters: 10 },
  source: "QR",
};

describe("validateCheckInInput", () => {
  it("accepts valid input", () => {
    expect(validateCheckInInput(base, sites, guards).ok).toBe(true);
  });
  it("rejects missing site", () => {
    expect(validateCheckInInput({ ...base, siteId: "nope" }, sites, guards).ok).toBe(false);
  });
  it("rejects missing guard", () => {
    expect(validateCheckInInput({ ...base, guardId: "nope" }, sites, guards).ok).toBe(false);
  });
  it("rejects bad timestamp", () => {
    expect(validateCheckInInput({ ...base, timestampUtc: "not-a-date" }, sites, guards).ok).toBe(false);
  });
  it("rejects future timestamp beyond skew", () => {
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    expect(validateCheckInInput({ ...base, timestampUtc: future }, sites, guards).ok).toBe(false);
  });
  it("requires notes for INCIDENT", () => {
    expect(validateCheckInInput({ ...base, status: "INCIDENT" }, sites, guards).ok).toBe(false);
    expect(validateCheckInInput({ ...base, status: "INCIDENT", notes: "x" }, sites, guards).ok).toBe(true);
  });
  it("validates GPS shape", () => {
    expect(validateCheckInInput({ ...base, gps: { lat: 1000, lng: 0 } }, sites, guards).ok).toBe(false);
  });
  it("validates manual shape", () => {
    const m = { ...base, locationMethod: "MANUAL" as const, gps: undefined, manualLocation: { label: "gate" } };
    expect(validateCheckInInput(m, sites, guards).ok).toBe(true);
    const bad = { ...m, manualLocation: { label: "" } };
    expect(validateCheckInInput(bad, sites, guards).ok).toBe(false);
  });
});

describe("isDuplicateCheckIn", () => {
  it("detects within 2 minutes", () => {
    const nowIso = new Date().toISOString();
    const cand = { ...base, timestampUtc: nowIso };
    const existing = [{ ...cand, id: "l1", createdAt: nowIso, schemaVersion: 1 } as any];
    expect(isDuplicateCheckIn(cand, existing)).toBe(true);
  });
  it("allows after 2 minutes", () => {
    const now = new Date();
    const candTime = now.toISOString();
    const oldTime = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    const existing = [{ ...base, id: "l1", timestampUtc: oldTime, createdAt: "", schemaVersion: 1 } as any];
    const cand = { ...base, timestampUtc: candTime };
    expect(isDuplicateCheckIn(cand, existing)).toBe(false);
  });
});
