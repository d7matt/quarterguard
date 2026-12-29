import { describe, expect, it } from "vitest";
import {
  buildMobileMoneyDisbursementBatches,
  classifyUgandaNetwork,
  normalizeUgandaMsisdn,
} from "./momoExport";
import { findEmptyPostsForRescue } from "./rescue";
import { buildFallbackPhoneCheckInInput } from "./fallbackPhone";
import { buildGuardVerificationUrl, DEFAULT_PUBLIC_VERIFY_BASE_URL, getGuardBadgeBaseUrl } from "./guardBadge";
import type { Guard, PayStatement, RosterAssignment, Site } from "../types/domain";

function makeGuard(
  overrides: Partial<Guard & { isActive?: boolean }> & { id: string; name: string; badgeForceId: string },
): Guard & { isActive?: boolean } {
  return {
    role: "GUARD",
    active: true,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    schemaVersion: 1,
    pinSalt: "",
    pinHash: "",
    policeVettingStatus: "VERIFIED",
    ...overrides,
  };
}

function makePayStatement(overrides: Partial<PayStatement> & { id: string; guardId: string }): PayStatement {
  return {
    monthLabel: "December 2026",
    basePayUgx: 350000,
    overtimeUgx: 0,
    allowancesUgx: 0,
    nssfEmployeeUgx: 17500,
    payeTaxUgx: 0,
    advancesUgx: 0,
    kitDeductionsUgx: 0,
    netPayUgx: 332500,
    ...overrides,
  };
}

function makeSite(overrides: Partial<Site> = {}): Site {
  return {
    id: "site-1",
    name: "Kololo Walk-In Gate",
    clientName: "Kololo Holdings",
    clientId: "client-1",
    areaZone: "Central",
    checkInIntervalMinutes: 240,
    gateCode: "KOL-01",
    gateQrPayload: "AP1|KOL-01",
    active: true,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    schemaVersion: 1,
    revision: 1,
    lat: 0.3475,
    lng: 32.5825,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
    expectedIntervalMinutes: 240,
    ...overrides,
  };
}

describe("V4.9.2 MTN MoMo & Airtel Bulk Disbursement Export", () => {
  it("normalizes Ugandan numbers and routes MTN vs Airtel prefixes accurately", () => {
    expect(normalizeUgandaMsisdn("0771 234 567")).toBe("256771234567");
    expect(normalizeUgandaMsisdn("+256781234567")).toBe("256781234567");
    expect(normalizeUgandaMsisdn("0761234567")).toBe("256761234567");
    expect(normalizeUgandaMsisdn("0701-234-567")).toBe("256701234567");
    expect(normalizeUgandaMsisdn("+256 751 234 567")).toBe("256751234567");
    expect(normalizeUgandaMsisdn("0741234567")).toBe("256741234567");
    expect(normalizeUgandaMsisdn("12345")).toBeNull();

    expect(classifyUgandaNetwork("256771234567")).toBe("MTN");
    expect(classifyUgandaNetwork("256781234567")).toBe("MTN");
    expect(classifyUgandaNetwork("256761234567")).toBe("MTN");
    expect(classifyUgandaNetwork("256701234567")).toBe("AIRTEL");
    expect(classifyUgandaNetwork("256751234567")).toBe("AIRTEL");
    expect(classifyUgandaNetwork("256741234567")).toBe("AIRTEL");
    expect(classifyUgandaNetwork("256711234567")).toBe("INVALID_OR_MISSING");
    expect(classifyUgandaNetwork(null)).toBe("INVALID_OR_MISSING");
  });

  it("excludes inactive/offboarded guards, zero payouts, flags missing numbers, and respects acknowledgedOnly", () => {
    const guards: Array<Guard & { isActive?: boolean }> = [
      makeGuard({ id: "g-mtn", name: "Okello Peter", badgeForceId: "F-001", personalPhone: "0771234567" }),
      makeGuard({ id: "g-airtel", name: "Namuli Grace", badgeForceId: "F-002", personalPhone: "+256701234567" }),
      makeGuard({ id: "g-off", name: "Retired Guard", badgeForceId: "F-003", personalPhone: "0781234567", active: false, isActive: false }),
      makeGuard({ id: "g-missing", name: "No Phone Guard", badgeForceId: "F-004" }),
      makeGuard({ id: "g-zero", name: "Zero Pay Guard", badgeForceId: "F-005", personalPhone: "0779999999" }),
    ];

    const payStatements: PayStatement[] = [
      makePayStatement({ id: "p1", guardId: "g-mtn", netPayUgx: 350000, acknowledgedAtUtc: "2026-12-28T10:00:00Z" }),
      makePayStatement({ id: "p2", guardId: "g-airtel", netPayUgx: 400000 }), // not acknowledged
      makePayStatement({ id: "p3", guardId: "g-off", netPayUgx: 300000, acknowledgedAtUtc: "2026-12-28T10:00:00Z" }),
      makePayStatement({ id: "p4", guardId: "g-missing", netPayUgx: 250000, acknowledgedAtUtc: "2026-12-28T10:00:00Z" }),
      makePayStatement({ id: "p5", guardId: "g-zero", netPayUgx: 0, acknowledgedAtUtc: "2026-12-28T10:00:00Z" }),
    ];

    const allBatch = buildMobileMoneyDisbursementBatches(guards, payStatements, "December 2026");
    expect(allBatch.mtnRows).toHaveLength(1);
    expect(allBatch.mtnRows[0].msisdn).toBe("256771234567");
    expect(allBatch.mtnTotalUgx).toBe(350000);
    expect(allBatch.airtelRows).toHaveLength(1);
    expect(allBatch.airtelRows[0].msisdn).toBe("256701234567");
    expect(allBatch.airtelTotalUgx).toBe(400000);
    expect(allBatch.flaggedGuards.map((f) => f.guardId)).toEqual(["g-missing"]);
    expect(allBatch.mtnCsv).toContain("MSISDN,Amount_UGX,Beneficiary_Name,Force_Number,Payment_Reference");

    const ackBatch = buildMobileMoneyDisbursementBatches(guards, payStatements, "December 2026", {
      acknowledgedOnly: true,
    });
    expect(ackBatch.mtnRows).toHaveLength(1);
    expect(ackBatch.airtelRows).toHaveLength(0);
    expect(ackBatch.airtelTotalUgx).toBe(0);
  });
});

describe("V4.9.2 Per-Site Parade Cutoff Window", () => {
  it("prevents premature 18:15 alarms when paradeCutoffLocal is set to 21:30", () => {
    const walkInSite = makeSite({ id: "site-late", paradeCutoffLocal: "21:30" });
    const standardSite = makeSite({ id: "site-std", paradeCutoffLocal: "18:15" });
    const rosters: RosterAssignment[] = [];

    // 19:00 local time — standard 18:15 site alerts, 21:30 walk-in site does NOT
    const at1900 = new Date(2026, 11, 29, 19, 0, 0);
    const alerts1900 = findEmptyPostsForRescue([walkInSite, standardSite], rosters, [], [], at1900);
    expect(alerts1900.map((a) => a.site.id)).toEqual(["site-std"]);

    // 21:35 local time — both sites alert
    const at2135 = new Date(2026, 11, 29, 21, 35, 0);
    const alerts2135 = findEmptyPostsForRescue([walkInSite, standardSite], rosters, [], [], at2135);
    expect(alerts2135.map((a) => a.site.id).sort()).toEqual(["site-late", "site-std"]);
  });
});

describe("V4.9.2 Kabiriti Missed-Call / SMS Fallback", () => {
  it("creates an UNVERIFIED check-in with FALLBACK_PHONE source and FALLBACK_PHONE_CALL flag", () => {
    const input = buildFallbackPhoneCheckInInput({
      siteId: "site-1",
      guardId: "guard-1",
      callerPhone: "0771234567",
      timestampUtc: "2026-12-29T18:20:00Z",
    });

    expect(input.source).toBe("FALLBACK_PHONE");
    expect(input.verificationStatus).toBe("UNVERIFIED");
    expect(input.locationMethod).toBe("MANUAL");
    expect(input.fraudFlags).toContain("FALLBACK_PHONE_CALL");
    expect(input.status).toBe("ALL_CLEAR");
  });
});

describe("V4.9.3 Pre-Release Security & Domain Fixes", () => {
  it("sanitizes CSV formula injection characters (=, +, -, @) with a leading single quote", () => {
    const guards: Array<Guard & { isActive?: boolean }> = [
      makeGuard({ id: "g-eq", name: "=SUM(A1:A2)", badgeForceId: "+CMD", personalPhone: "0771234567" }),
      makeGuard({ id: "g-at", name: "@RISK", badgeForceId: "-001", personalPhone: "0701234567" }),
    ];
    const payStatements: PayStatement[] = [
      makePayStatement({ id: "p-eq", guardId: "g-eq", netPayUgx: 100000 }),
      makePayStatement({ id: "p-at", guardId: "g-at", netPayUgx: 120000 }),
    ];

    const batch = buildMobileMoneyDisbursementBatches(guards, payStatements, "December 2026");
    expect(batch.mtnCsv).toContain("'=SUM(A1:A2)");
    expect(batch.mtnCsv).toContain("'+CMD");
    expect(batch.airtelCsv).toContain("'@RISK");
    expect(batch.airtelCsv).toContain("'-001");
  });

  it("defaults guard badge verification URL to https://quarterguard.vercel.app on local, native, http, and bare vercel.app origins", () => {
    const originalWindow = (globalThis as any).window;
    const cases = [
      { protocol: "http:", hostname: "localhost", origin: "http://localhost:5173" },
      { protocol: "capacitor:", hostname: "localhost", origin: "capacitor://localhost" },
      { protocol: "http:", hostname: "example.com", origin: "http://example.com" },
      { protocol: "https:", hostname: "vercel.app", origin: "https://vercel.app" },
    ];
    try {
      for (const loc of cases) {
        (globalThis as any).window = { location: loc };
        expect(getGuardBadgeBaseUrl()).toBe(DEFAULT_PUBLIC_VERIFY_BASE_URL);
        expect(DEFAULT_PUBLIC_VERIFY_BASE_URL).toBe("https://quarterguard.vercel.app");
        expect(buildGuardVerificationUrl("guard-123", getGuardBadgeBaseUrl())).toBe(
          "https://quarterguard.vercel.app/?verifyGuard=guard-123",
        );
      }
      (globalThis as any).window = {
        location: { protocol: "https:", hostname: "zamu-app.vercel.app", origin: "https://zamu-app.vercel.app" },
      };
      expect(getGuardBadgeBaseUrl()).toBe("https://zamu-app.vercel.app");
    } finally {
      (globalThis as any).window = originalWindow;
    }
  });
});
