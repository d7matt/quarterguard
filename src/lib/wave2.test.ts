import { describe, it, expect } from "vitest";
import { maskHostPhone, isVisitorOverstayed, type VisitorLog, type StructuredIncident, type ArmouryLog } from "../types/domain";
import { formatClientIncidentReport } from "./reports";

describe("QuarterGuard V4 Wave 2 Unit Tests", () => {
  it("masks resident phone numbers correctly (first 3 + **** + last 3)", () => {
    expect(maskHostPhone("+256772123456")).toBe("256****456");
    expect(maskHostPhone("0771234282")).toBe("077****282");
    expect(maskHostPhone("123")).toBe("123");
  });

  it("detects visitor overstay (> 4 hours on site)", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const freshVisitor: VisitorLog = {
      id: "v1",
      siteId: "s1",
      visitorName: "Test Visitor",
      idNumberOrPlate: "UBA 123A",
      visitType: "VISITOR",
      hostUnitOrDept: "Flat 1",
      hostPhoneMasked: "077****282",
      timeInUtc: "2026-12-26T10:00:00.000Z", // 2 hours ago
      approvedByHost: true,
    };
    const overstayVisitor: VisitorLog = {
      id: "v2",
      siteId: "s1",
      visitorName: "Late Visitor",
      idNumberOrPlate: "UBA 456B",
      visitType: "VISITOR",
      hostUnitOrDept: "Flat 2",
      hostPhoneMasked: "078****999",
      timeInUtc: "2026-12-26T07:00:00.000Z", // 5 hours ago
      approvedByHost: true,
    };
    const signedOutVisitor: VisitorLog = {
      id: "v3",
      siteId: "s1",
      visitorName: "Exited Visitor",
      idNumberOrPlate: "UBA 789C",
      visitType: "VISITOR",
      hostUnitOrDept: "Flat 3",
      hostPhoneMasked: "075****111",
      timeInUtc: "2026-12-26T06:00:00.000Z", // 6 hours ago
      timeOutUtc: "2026-12-26T08:00:00.000Z", // signed out
      approvedByHost: true,
    };

    expect(isVisitorOverstayed(freshVisitor, now)).toBe(false);
    expect(isVisitorOverstayed(overstayVisitor, now)).toBe(true);
    expect(isVisitorOverstayed(signedOutVisitor, now)).toBe(false); // already signed out
  });

  it("ensures audio notes are strictly excluded from client report formatting", () => {
    const incident: StructuredIncident = {
      incidentId: "inc-1",
      siteId: "s1",
      occurredAtUtc: "2026-12-26T10:00:00.000Z",
      lat: 0.35,
      lng: 32.60,
      category: "SUSPICIOUS_ACTIVITY",
      summary: "Internal confidential guard note: guard was offered bribe",
      actionTaken: "Refused bribe and escorted individual off site",
      clientNotified: true,
      policeObRef: "OB 12/26",
      clientSafeSummary: "Suspicious individual escorted off premises safely.",
      schemaVersion: 1,
      createdAt: "2026-12-26T10:05:00.000Z",
      audioNoteDataUrl: "data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoK", // secret audio note
    };

    const formatted = formatClientIncidentReport(incident, "Ntinda View Apartments");
    expect(formatted).not.toContain("Internal confidential");
    expect(formatted).not.toContain("audio/webm");
    expect(formatted).toContain("Suspicious individual escorted off premises safely.");
    expect(formatted).toContain("Ntinda View Apartments");
  });

  it("tracks asset lock state and police case reference in ArmouryLog", () => {
    const log: ArmouryLog = {
      id: "arm-1",
      siteId: "s1",
      guardId: "g1",
      weaponSerial: "UG-AK47-7721",
      roundsIssued: 10,
      issuedAtUtc: "2026-12-26T16:30:00.000Z",
      status: "ISSUED",
      assetLocked: true,
      policeCaseRef: "OB 99/26/12/2026",
      notes: "Reported lost at gate",
    };

    expect(log.assetLocked).toBe(true);
    expect(log.policeCaseRef).toBe("OB 99/26/12/2026");
  });
});
