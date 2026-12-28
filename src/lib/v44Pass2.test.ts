import { describe, expect, it } from "vitest";
import {
  MICRO_DRILLS,
  computeCareerRank,
  computeEarnedBadges,
  evaluateMicroDrillAttempt,
} from "./microDrills";
import {
  analyzeIncidentPatterns,
  computeClientSecurityHealthScore,
} from "./riskRadar";
import type {
  ClientTicket,
  FacilityCheck,
  GuardCommendation,
  PublishedClientEvent,
  Site,
  StructuredIncident,
} from "../types/domain";

function makeLocalIso(hour: number, minute = 15, day = 10): string {
  const d = new Date(2026, 11, day, hour, minute, 0, 0);
  return d.toISOString();
}

function makeSite(id: string, name: string): Site {
  return {
    id,
    name,
    clientName: "Client Co",
    clientId: "c-1",
    areaZone: "Central",
    checkInIntervalMinutes: 60,
    gateCode: "1234",
    gateQrPayload: `QR-${id}`,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    schemaVersion: 1,
    revision: 1,
    lat: 0.3476,
    lng: 32.5825,
    geofenceRadiusMeters: 100,
    shiftStart: "06:00",
    shiftEnd: "18:00",
    expectedIntervalMinutes: 60,
  };
}

function makeIncident(siteId: string, occurredAtUtc: string, idx: number): StructuredIncident {
  return {
    incidentId: `inc-${idx}`,
    siteId,
    occurredAtUtc,
    lat: 0.3476,
    lng: 32.5825,
    category: "INTRUSION",
    summary: "Suspicious activity near fence",
    actionTaken: "Checked perimeter and logged OB",
    clientNotified: false,
    clientSafeSummary: "",
    createdAt: occurredAtUtc,
    schemaVersion: 1,
  };
}

function makeCommendation(id: string, rating: number): GuardCommendation {
  return {
    id,
    clientId: "c-1",
    guardId: "g-1",
    rating,
    badgeTag: "Alert & Vigilant",
    comment: "Great night shift",
    createdAtUtc: "2026-12-20T06:00:00.000Z",
  };
}

describe("V4.4.0 Pass 2 — Micro-Drills & Career Ladder", () => {
  it("defines 6 Ugandan security micro-drills with 3-point summary and 2-question check", () => {
    expect(MICRO_DRILLS).toHaveLength(6);
    for (const drill of MICRO_DRILLS) {
      expect(drill.summary).toHaveLength(3);
      expect(drill.questions).toHaveLength(2);
    }
  });

  it("evaluates micro-drill quiz attempts accurately", () => {
    const drill = MICRO_DRILLS[0];
    const correct = drill.questions.map((q) => q.correctIndex);
    expect(evaluateMicroDrillAttempt(drill, correct)).toEqual({
      passed: true,
      score: 2,
      total: 2,
    });

    const wrong = [(correct[0] + 1) % 3, correct[1]];
    expect(evaluateMicroDrillAttempt(drill, wrong)).toEqual({
      passed: false,
      score: 1,
      total: 2,
    });
  });

  it("advances career rank and derives badges from real drills and commendations", () => {
    expect(computeCareerRank(0, 0, "PROBATIONARY")).toBe("PROBATIONARY");
    expect(computeCareerRank(2, 0, "PROBATIONARY")).toBe("CERTIFIED_GUARD");
    expect(computeCareerRank(4, 1, "CERTIFIED_GUARD")).toBe("SENIOR_ARMED");
    expect(computeCareerRank(6, 2, "SENIOR_ARMED")).toBe("PATROL_SUPERVISOR");

    const badges = computeEarnedBadges(6, [
      makeCommendation("cm-1", 5),
      makeCommendation("cm-2", 5),
    ]);
    const ids = badges.map((b) => b.id);
    expect(ids).toContain("first-drill");
    expect(ids).toContain("sharp-sentinel");
    expect(ids).toContain("drill-master");
    expect(ids).toContain("client-praised");
    expect(ids).toContain("five-star-pro");
  });
});

describe("V4.4.0 Pass 2 — Risk Radar", () => {
  it("detects peak night time windows, hotspot sites, and actionable recommendations", () => {
    const sites = [makeSite("s-1", "Kololo Annex"), makeSite("s-2", "Ntinda Depot")];
    const incidents = [
      makeIncident("s-1", makeLocalIso(2), 1),
      makeIncident("s-1", makeLocalIso(3), 2),
      makeIncident("s-2", makeLocalIso(14), 3),
    ];
    const patrolEvents = [
      { siteId: "s-1", status: "INCIDENT", timestampUtc: makeLocalIso(4) },
      { siteId: "s-2", status: "ALL_CLEAR", timestampUtc: makeLocalIso(23) },
    ];

    const report = analyzeIncidentPatterns(incidents, patrolEvents, sites);
    expect(report.totalIncidents).toBe(4);
    expect(report.peakWindow?.window).toBe("02:00–05:00");
    expect(report.peakWindow?.count).toBe(3);
    expect(report.hotspots).toHaveLength(1);
    expect(report.hotspots[0].siteName).toBe("Kololo Annex");
    expect(report.hotspots[0].incidentCount).toBe(3);
    expect(report.recommendations.some((r) => r.includes("02:00–05:00"))).toBe(true);
    expect(report.recommendations.some((r) => r.includes("Kololo Annex"))).toBe(true);
  });

  it("handles zero incidents gracefully", () => {
    const report = analyzeIncidentPatterns([], [], [makeSite("s-1", "Main Gate")]);
    expect(report.totalIncidents).toBe(0);
    expect(report.peakWindow).toBeNull();
    expect(report.hotspots).toHaveLength(0);
    expect(report.recommendations).toHaveLength(1);
  });
});

describe("V4.4.0 Pass 2 — Client Security Health Score", () => {
  const mkEvent = (id: string, status: PublishedClientEvent["status"]): PublishedClientEvent => ({
    id,
    clientId: "c-1",
    siteId: "s-1",
    timestampUtc: "2026-12-27T01:00:00.000Z",
    status,
    notes: "ok",
  });

  const mkCheck = (id: string, allOk: boolean): FacilityCheck => ({
    id,
    siteId: "s-1",
    siteName: "Main Gate",
    clientId: "c-1",
    checkedById: "g-1",
    checkedByName: "Peter",
    generatorFuelOk: allOk,
    perimeterLightsOk: allOk,
    fireExtinguisherOk: true,
    waterTankOk: true,
    gateLocksOk: true,
    maintenanceNote: "",
    publishedToClient: true,
    checkedAtUtc: "2026-12-27T05:00:00.000Z",
  });

  const mkTicket = (id: string, status: ClientTicket["status"]): ClientTicket => ({
    id,
    companyId: "company-1",
    clientId: "c-1",
    siteName: "Main Gate",
    ticketType: "ROUTINE_FEEDBACK",
    description: "test",
    status,
    createdAtUtc: "2026-12-26T10:00:00.000Z",
  });

  it("returns A+ (100/100) for all-clear patrols, resolved tickets, and passing checks", () => {
    const result = computeClientSecurityHealthScore(
      [mkEvent("e1", "ALL_CLEAR"), mkEvent("e2", "ALL_CLEAR")],
      [mkCheck("fc1", true)],
      [mkTicket("t1", "RESOLVED")]
    );
    expect(result.score).toBe(100);
    expect(result.grade).toBe("A+");
  });

  it("returns lower grades when incidents, open tickets, and failed facility items occur", () => {
    const result = computeClientSecurityHealthScore(
      [mkEvent("e1", "INCIDENT"), mkEvent("e2", "ALL_CLEAR")],
      [mkCheck("fc1", false)],
      [mkTicket("t1", "OPEN")]
    );
    // Patrol: 50% -> 25; Tickets: 0% -> 0; Facility: 3/5 (60%) -> 15 => 40 (C)
    expect(result.score).toBe(40);
    expect(result.grade).toBe("C");
  });

  it("returns grade B for mid-range health metrics", () => {
    const result = computeClientSecurityHealthScore(
      [mkEvent("e1", "ALL_CLEAR"), mkEvent("e2", "ALL_CLEAR"), mkEvent("e3", "RELIEF_LATE")],
      [mkCheck("fc1", true)],
      [mkTicket("t1", "RESOLVED")]
    );
    // Patrol: 67% -> 34; Tickets: 25; Facility: 25 => 84 (B)
    expect(result.score).toBe(84);
    expect(result.grade).toBe("B");
  });

  it("returns N/A and null score when client has zero patrols, checks, and tickets", () => {
    const result = computeClientSecurityHealthScore([], [], []);
    expect(result.score).toBeNull();
    expect(result.grade).toBe("N/A");
    expect(result.label).toBe("Not enough data");
  });
});
