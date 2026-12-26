import { describe, it, expect } from "vitest";
import { nightShiftWindow, computeCompliance } from "./compliance";
import type { Site, CheckInLog } from "../types/domain";

const site: Site = { id: "s1", name: "Site", clientName: "C", clientId: "c1", areaZone: "A", checkInIntervalMinutes: 60, gateCode: "AAAAAAAAAAAA", gateQrPayload: "AP1|AAAAAAAAAAAA", active: true, createdAt: "", updatedAt: "", schemaVersion: 1, revision: 1, lat: 0, lng: 0, geofenceRadiusMeters: 75, shiftStart: "18:00", shiftEnd: "06:00", expectedIntervalMinutes: 240 };

describe("nightShiftWindow", () => {
  it("returns 10-hour window", () => {
    const w = nightShiftWindow(new Date("2026-12-25T22:00:00.000Z"));
    expect(w.endUtc.getTime() - w.startUtc.getTime()).toBe(10 * 60 * 60 * 1000);
  });
});

describe("computeCompliance", () => {
  it("counts incidents/late reliefs as coverage", () => {
    const w = nightShiftWindow(new Date("2026-12-25T22:00:00.000Z"));
    const logs: CheckInLog[] = [
      { id: "1", siteId: "s1", guardId: "g1", timestampUtc: "2026-12-25T20:10:00.000Z", status: "INCIDENT", locationMethod: "GPS", gps: { lat: 0, lng: 0 }, source: "QR", schemaVersion: 1, createdAt: "" },
      { id: "2", siteId: "s1", guardId: "g1", timestampUtc: "2026-12-25T21:10:00.000Z", status: "RELIEF_LATE", locationMethod: "GPS", gps: { lat: 0, lng: 0 }, source: "QR", schemaVersion: 1, createdAt: "" },
    ];
    const c = computeCompliance([site], logs, new Date("2026-12-25T22:00:00.000Z"), w);
    expect(c.sites[0].logged).toBe(2);
    expect(c.sites[0].incidents).toBe(1);
    expect(c.sites[0].lateReliefs).toBe(1);
  });
  it("no logs => no-check-in", () => {
    const w = nightShiftWindow(new Date("2026-12-25T22:00:00.000Z"));
    const c = computeCompliance([site], [], new Date("2026-12-25T22:00:00.000Z"), w);
    expect(c.sites[0].status).toBe("NO_CHECK_IN");
    expect(c.sites[0].logged).toBe(0);
  });
  it("expected for 60-min interval over 10h = 10", () => {
    const w = nightShiftWindow(new Date("2026-12-25T22:00:00.000Z"));
    const c = computeCompliance([site], [], new Date("2026-12-25T22:00:00.000Z"), w);
    expect(c.sites[0].expected).toBe(10);
  });
});