import { describe, it, expect } from "vitest";
import { generateMorningReport, resolveReportWindow, formatReportForWhatsApp } from "./report";
import type { Site, Guard, CheckInLog } from "../types/domain";

function makeSite(id: string, clientName: string, interval: number = 60, active: boolean = true): Site {
  return {
    id,
    name: `Site ${id}`,
    clientName,
    clientId: `c-${id}`,
    areaZone: "Zone",
    checkInIntervalMinutes: interval,
    gateCode: `CODE${id}`,
    gateQrPayload: `AP1|CODE${id}`,
    active,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
    revision: 1,
    lat: 0.3475,
    lng: 32.5825,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
  };
}

function makeGuard(id: string, name: string): Guard {
  return {
    id,
    name,
    badgeForceId: `BADGE-${id}`,
    role: "GUARD",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
    pinSalt: "salt",
    pinHash: "hash",
  };
}

function makeLog(id: string, siteId: string, guardId: string, timestamp: string, status: "ALL_CLEAR" | "INCIDENT" | "RELIEF_LATE" = "ALL_CLEAR"): CheckInLog {
  return {
    id,
    siteId,
    guardId,
    timestampUtc: timestamp,
    status,
    locationMethod: "GPS",
    gps: { lat: 0, lng: 0 },
    source: "QR",
    schemaVersion: 1,
    createdAt: timestamp,
  };
}

describe("Morning Report Aggregation (B-05)", () => {
  it("handles empty period cleanly", () => {
    const sites = [makeSite("s1", "Client A")];
    const guards = [makeGuard("g1", "Guard 1")];
    const logs: CheckInLog[] = [];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      period: { type: "today" },
    });

    expect(report.summary.totalCheckIns).toBe(0);
    expect(report.summary.uniqueGuardsCount).toBe(0);
    expect(report.summary.incidentsCount).toBe(0);
    expect(report.summary.lateReliefsCount).toBe(0);
    expect(report.logDetails.length).toBe(0);
    expect(report.exceptions.length).toBe(0);
  });

  it("computes totals and unique guards correctly", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const start = new Date(now.getTime() - 1000 * 60 * 60 * 2).toISOString(); // 2 hours ago
    const mid = new Date(now.getTime() - 1000 * 60 * 60 * 1).toISOString();  // 1 hour ago

    const sites = [makeSite("s1", "Client A")];
    const guards = [makeGuard("g1", "Guard 1"), makeGuard("g2", "Guard 2")];
    const logs = [
      makeLog("l1", "s1", "g1", start, "ALL_CLEAR"),
      makeLog("l2", "s1", "g1", mid, "INCIDENT"),
      makeLog("l3", "s1", "g2", mid, "RELIEF_LATE"),
    ];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      period: { type: "last_24h" },
      now,
    });

    expect(report.summary.totalCheckIns).toBe(3);
    expect(report.summary.uniqueGuardsCount).toBe(2);
    expect(report.summary.incidentsCount).toBe(1);
    expect(report.summary.lateReliefsCount).toBe(1);
    expect(report.uniqueGuards.find((g) => g.id === "g1")?.checkInCount).toBe(2);
    expect(report.logDetails.length).toBe(3);
    expect(report.exceptions.length).toBe(2);
  });

  it("handles multiple sites under one client", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const ts = new Date(now.getTime() - 1000 * 60 * 60).toISOString();

    const sites = [
      makeSite("s1", "Client A", 60),
      makeSite("s2", "Client A", 60),
      makeSite("s3", "Client B", 60), // Different client
    ];
    const guards = [makeGuard("g1", "Guard 1")];
    const logs = [
      makeLog("l1", "s1", "g1", ts, "ALL_CLEAR"),
      makeLog("l2", "s2", "g1", ts, "ALL_CLEAR"),
      makeLog("l3", "s3", "g1", ts, "ALL_CLEAR"), // Should be filtered out
    ];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      clientName: "Client A",
      period: { type: "last_24h" },
      now,
    });

    expect(report.summary.totalCheckIns).toBe(2);
    expect(report.siteSummaries.length).toBe(2);
    expect(report.siteSummaries.map((s) => s.siteId)).toContain("s1");
    expect(report.siteSummaries.map((s) => s.siteId)).toContain("s2");
    expect(report.siteSummaries.map((s) => s.siteId)).not.toContain("s3");
  });

  it("resolves date boundaries for last_night properly", () => {
    const now = new Date("2026-12-25T01:00:00.000Z"); // 04:00 Kampala on Dec 25
    const window = resolveReportWindow({ type: "last_night" }, now);
    
    expect(window.startUtc.toISOString()).toBe("2026-12-24T17:00:00.000Z");
    expect(window.endUtc.toISOString()).toBe("2026-12-25T03:00:00.000Z");
  });

  it("formats for WhatsApp correctly", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const sites = [makeSite("s1", "Client A")];
    const guards = [makeGuard("g1", "Guard 1")];
    const logs = [makeLog("l1", "s1", "g1", new Date(now.getTime() - 1000 * 60).toISOString(), "INCIDENT")];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      clientName: "Client A",
      period: { type: "last_24h" },
      now,
    });

    const text = formatReportForWhatsApp(report);
    expect(text).toContain("Zamu Night Summary");
    expect(text).toContain("VERIFIED:");
    expect(text).toContain("MISSED:");
    expect(text).toContain("Action today:");
    expect(text).toContain("INCIDENT");
  });
});
