import { describe, it, expect } from "vitest";
import {
  generateMorningReport,
  generateClientReportDTOs,
  computePoliceLicencePackData,
  computeMonthlyInvoiceProof,
  formatDirectorReportForWhatsApp,
} from "./reports";
import type { ArmouryLog, Site, Guard, CheckInLog, CheckInSource, RosterAssignment } from "../types/domain";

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

describe("V4.2.3 Report & Compliance Fixes", () => {
  it("Licence Pack excludes guards with blank nin/nssfNumber from Fully compliant and filters firearms to 30 days", () => {
    const now = new Date("2026-12-28T08:00:00.000Z");
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const fortyDaysAgo = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString();

    const guards: Guard[] = [
      {
        ...makeGuard("g-full", "Fully Compliant"),
        nin: "CM1234567890AB",
        nssfNumber: "NSSF-100",
        trainingCompleted: true,
        policeVettingStatus: "VERIFIED",
      },
      {
        ...makeGuard("g-no-nin", "Blank NIN"),
        nin: "   ",
        nssfNumber: "NSSF-200",
        trainingCompleted: true,
        policeVettingStatus: "VERIFIED",
      },
      {
        ...makeGuard("g-no-nssf", "Blank NSSF"),
        nin: "CM9999999999CD",
        nssfNumber: "",
        trainingCompleted: true,
        policeVettingStatus: "VERIFIED",
      },
      {
        ...makeGuard("g-no-training", "No Training"),
        nin: "CM1111111111EF",
        nssfNumber: "NSSF-300",
        trainingCompleted: false,
        policeVettingStatus: "VERIFIED",
      },
    ];

    const armoury: ArmouryLog[] = [
      {
        id: "arm-recent",
        siteId: "s1",
        guardId: "g-full",
        weaponSerial: "W-1",
        roundsIssued: 10,
        issuedAtUtc: tenDaysAgo,
        status: "ISSUED",
      },
      {
        id: "arm-old",
        siteId: "s1",
        guardId: "g-full",
        weaponSerial: "W-2",
        roundsIssued: 10,
        issuedAtUtc: fortyDaysAgo,
        status: "RETURNED",
      },
    ];

    const pack = computePoliceLicencePackData(guards, [makeSite("s1", "Client A")], armoury, now);
    expect(pack.totalGuards).toBe(4);
    expect(pack.vettedCount).toBe(3); // excludes g-no-nin
    expect(pack.nssfCount).toBe(3); // excludes g-no-nssf
    expect(pack.fullyCompliantCount).toBe(1); // only g-full
    expect(pack.firearmMovementCount).toBe(1); // only arm-recent within 30 days
    expect(pack.complianceStatus).toBe("PENDING VETTING");
  });

  it("Invoice Proof uses real roster and VERIFIED check-in counts instead of hardcoded 62", async () => {
    const sites = [makeSite("s1", "Acme Ltd"), makeSite("s2", "Beta Ltd")];
    const rosters: RosterAssignment[] = [
      { id: "r1", siteId: "s1", shiftDate: "2026-12-01", shiftType: "DAY", assignedGuardId: "g1", status: "CLOCKED_IN" },
      { id: "r2", siteId: "s1", shiftDate: "2026-12-01", shiftType: "NIGHT", assignedGuardId: "g2", status: "SCHEDULED" },
      { id: "r3", siteId: "s1", shiftDate: "2026-12-02", shiftType: "DAY", assignedGuardId: "g1", status: "CLOCKED_IN" },
      { id: "r4", siteId: "s1", shiftDate: "2026-12-02", shiftType: "NIGHT", assignedGuardId: "g2", status: "ABSENT" },
    ];
    const logs: CheckInLog[] = [
      { ...makeLog("l1", "s1", "g1", "2026-12-01T08:00:00.000Z"), verificationStatus: "VERIFIED" },
      { ...makeLog("l2", "s1", "g2", "2026-12-01T20:00:00.000Z"), verificationStatus: "UNVERIFIED" },
      { ...makeLog("l3", "s1", "g1", "2026-12-02T08:00:00.000Z"), verificationStatus: "VERIFIED" },
      { ...makeLog("l4", "s1", "g1", "2026-11-30T08:00:00.000Z"), verificationStatus: "VERIFIED" }, // outside month
    ];

    const proof = await computeMonthlyInvoiceProof("2026-12-01", "2026-12-31", { sites, rosters, logs });
    const s1 = proof.find((p) => p.siteId === "s1")!;
    const s2 = proof.find((p) => p.siteId === "s2")!;

    expect(s1.scheduledShifts).toBe(4);
    expect(s1.verifiedShifts).toBe(2);
    expect(s1.complianceRate).toBe(50);

    expect(s2.scheduledShifts).toBe(0);
    expect(s2.verifiedShifts).toBe(0);
    expect(s2.complianceRate).toBe(0);
  });

  it("Director Report counts real Incident records, titles today properly, and uses elapsed hours", () => {
    const now = new Date("2026-12-28T05:00:00.000Z"); // 08:00 AM Kampala
    const sites = [makeSite("s1", "Acme Ltd", 60)];
    const guards = [makeGuard("g1", "Guard 1")];
    const logs = [
      makeLog("l1", "s1", "g1", "2026-12-28T04:00:00.000Z", "ALL_CLEAR", "GPS", "QR"),
    ];
    const report = generateMorningReport({
      sites,
      guards,
      logs,
      incidents: [
        {
          incidentId: "inc-1",
          siteId: "s1",
          occurredAtUtc: "2026-12-28T03:30:00.000Z",
          lat: 0.3475,
          lng: 32.5825,
          category: "INTRUSION",
          summary: "Perimeter alarm checked",
          actionTaken: "Area secured",
          clientNotified: false,
          clientSafeSummary: "Perimeter alarm checked and secured",
          schemaVersion: 1,
          createdAt: "2026-12-28T03:30:00.000Z",
        },
      ],
      period: { type: "today" },
      now,
    });

    expect(report.summary.incidentsCount).toBe(1);
    expect(report.summary.totalExpected).toBe(8); // 8 hours elapsed (00:00–08:00 Kampala), not 24
    const waText = formatDirectorReportForWhatsApp(report);
    expect(waText).toContain("Today's Operations & Patrol Summary");
  });
});

