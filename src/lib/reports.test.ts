import { describe, it, expect } from "vitest";
import { generateMorningReport, generateClientReportDTOs } from "./reports";
import type { Site, Guard, CheckInLog, CheckInSource } from "../types/domain";

function makeSite(id: string, clientName: string, interval: number = 60, active: boolean = true): Site {
  return {
    id,
    name: `Site ${id}`,
    clientName,
    clientId: `c-${id}`,
    areaZone: "Central Zone",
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
    postType: "UNARMED",
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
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

function makeLog(
  id: string,
  siteId: string,
  guardId: string,
  timestamp: string,
  status: "ALL_CLEAR" | "INCIDENT" | "RELIEF_LATE" = "ALL_CLEAR",
  locationMethod: "GPS" | "MANUAL" = "GPS",
  source: CheckInSource = "QR",
  notes?: string
): CheckInLog {
  return {
    id,
    siteId,
    guardId,
    timestampUtc: timestamp,
    status,
    locationMethod,
    gps: locationMethod === "GPS" ? { lat: 0, lng: 0 } : undefined,
    manualLocation: locationMethod === "MANUAL" ? { label: "Gate Manual" } : undefined,
    source,
    notes,
    schemaVersion: 1,
    createdAt: timestamp,
  };
}

describe("Wave 3A Two-Tier Reports & Unit Tests", () => {
  it("ClientReportDTO leaks zero guard names, notes, unverified scan timestamps, or fraud flags", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const ts = new Date(now.getTime() - 1000 * 60 * 60).toISOString();

    const sites = [makeSite("s1", "Acme Corp")];
    const guards = [makeGuard("g1", "Secret Guard Name John")];
    const logs = [
      makeLog("l1", "s1", "g1", ts, "INCIDENT", "MANUAL", "MANUAL_SITE", "Confidential incident notes about guard behavior"),
    ];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      period: { type: "last_24h" },
      now,
    });

    const dtos = generateClientReportDTOs(report);
    expect(dtos.length).toBe(1);

    const dto = dtos[0];
    expect(dto.clientName).toBe("Acme Corp");
    expect(dto.siteName).toBe("Site s1");
    expect(dto.area).toBe("Central Zone");
    expect(typeof dto.plannedVisits).toBe("number");
    expect(typeof dto.verifiedVisits).toBe("number");
    expect(typeof dto.coveragePercent).toBe("number");
    expect(typeof dto.statusLabel).toBe("string");

    const dtoJson = JSON.stringify(dto);
    expect(dtoJson).not.toContain("Secret Guard Name John");
    expect(dtoJson).not.toContain("Confidential incident notes");
    expect(dtoJson).not.toContain(ts);
    expect(dtoJson).not.toContain("INCIDENT");
    expect(dtoJson).not.toContain("fraudFlags");
  });

  it("verifies Director exception ordering (Incidents first, then Late Reliefs)", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const t1 = new Date(now.getTime() - 1000 * 60 * 120).toISOString();
    const t2 = new Date(now.getTime() - 1000 * 60 * 60).toISOString();

    const sites = [makeSite("s1", "Client A")];
    const guards = [makeGuard("g1", "Guard 1"), makeGuard("g2", "Guard 2")];
    const logs = [
      makeLog("l1", "s1", "g1", t1, "RELIEF_LATE", "GPS", "QR", "Late relief note"),
      makeLog("l2", "s1", "g2", t2, "INCIDENT", "GPS", "QR", "Major incident note"),
    ];

    const report = generateMorningReport({
      sites,
      guards,
      logs,
      period: { type: "last_24h" },
      now,
    });

    expect(report.exceptions.length).toBe(2);
    expect(report.exceptions[0].status).toBe("INCIDENT");
    expect(report.exceptions[0].guardName).toBe("Guard 2");
    expect(report.exceptions[1].status).toBe("RELIEF_LATE");
    expect(report.exceptions[1].guardName).toBe("Guard 1");
  });

  it("ClientReportDTO never leaks V2 inspection fields (weapon serials, rounds, disciplinary status, duty officer notes, photo data URLs)", () => {
    const now = new Date("2026-12-25T10:00:00.000Z");
    const ts = new Date(now.getTime() - 1000 * 60 * 60).toISOString();

    const site = makeSite("s1", "Secure Client");
    site.postType = "ARMED";
    site.assignedWeaponSerial = "AK47-SECRET-123";
    site.assignedRounds = 10;

    const guard = makeGuard("g1", "Guard Alpha");
    const log: CheckInLog = {
      ...makeLog("l1", "s1", "g1", ts, "INCIDENT", "GPS", "QR", "Duty officer dispatch note"),
      inspection: {
        guardStatus: "SLEEPING_ON_POST",
        uniformAndNameTagOk: false,
        obSigned: false,
        weaponChecked: true,
        weaponSerialMatched: false,
        countedRounds: 8,
        weaponCondition: "UNATTENDED",
        photoEvidenceDataUrl: "data:image/jpeg;base64,SECRET_PHOTO",
      },
    };

    const report = generateMorningReport({
      sites: [site],
      guards: [guard],
      logs: [log],
      period: { type: "last_24h" },
      now,
    });

    const dtos = generateClientReportDTOs(report);
    expect(dtos.length).toBe(1);
    const dtoJson = JSON.stringify(dtos[0]);

    expect(dtoJson).not.toContain("AK47-SECRET-123");
    expect(dtoJson).not.toContain("10");
    expect(dtoJson).not.toContain("8");
    expect(dtoJson).not.toContain("SLEEPING_ON_POST");
    expect(dtoJson).not.toContain("UNATTENDED");
    expect(dtoJson).not.toContain("SECRET_PHOTO");
    expect(dtoJson).not.toContain("Duty officer dispatch note");
  });
});

