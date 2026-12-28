import { describe, expect, it } from "vitest";
import { findEmptyPostsForRescue } from "./rescue";
import { computeObEntryHash, formatObNumber, OB_GENESIS_PREV_HASH, verifyObChain } from "./occurrenceBook";
import { buildServiceCertificatePayload } from "./pdfExport";
import { computeSiteProfitability } from "../components/reports/SiteProfitabilityCard";
import type { Guard, OccurrenceBookEntry, RosterAssignment, Site } from "../types/domain";

function makeSite(overrides: Partial<Site> = {}): Site {
  return {
    id: "site-1",
    name: "Ntinda Plaza",
    clientName: "Ntinda Holdings",
    clientId: "client-1",
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    areaZone: "Ntinda",
    checkInIntervalMinutes: 30,
    gateCode: "NTINDA123456",
    gateQrPayload: "AP1|NTINDA123456",
    active: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    schemaVersion: 1,
    revision: 1,
    lat: 0.35,
    lng: 32.6,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
    postType: "ARMED",
    requiredSpecialization: "ARMED",
    ...overrides,
  };
}

function makeGuard(overrides: Partial<Guard> = {}): Guard {
  return {
    id: "g-1",
    name: "Guard One",
    badgeForceId: "GP-001",
    role: "GUARD",
    specialization: "ARMED",
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    active: true,
    standbyAvailable: true,
    policeVettingStatus: "VERIFIED",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    schemaVersion: 1,
    pinSalt: "salt",
    pinHash: "hash",
    ...overrides,
  };
}

describe("V4.3.0 (a) 18:15 Empty Post Rescue", () => {
  it("ignores scheduled posts before 18:15 unless preview is enabled", () => {
    const site = makeSite();
    const roster: RosterAssignment[] = [
      { id: "r-1", siteId: site.id, shiftDate: "2026-12-28", shiftType: "NIGHT", assignedGuardId: "g-missing", status: "SCHEDULED" },
    ];
    const nowBeforeGrace = new Date(2026, 11, 28, 18, 10, 0);

    expect(findEmptyPostsForRescue([site], roster, [], [], nowBeforeGrace)).toHaveLength(0);
    expect(findEmptyPostsForRescue([site], roster, [], [], nowBeforeGrace, { preview: true })).toHaveLength(1);
  });

  it("detects uncovered site past 18:15 and ranks active, non-fatigued standby guards by zone, region, and specialization", () => {
    const site = makeSite({ id: "site-ntinda", zoneId: "zone-nakawa", regionId: "reg-central", requiredSpecialization: "ARMED" });
    const coveredSite = makeSite({ id: "site-covered", name: "Covered Site" });

    const roster: RosterAssignment[] = [
      { id: "r-empty", siteId: site.id, shiftDate: "2026-12-28", shiftType: "NIGHT", assignedGuardId: "g-missing", status: "SCHEDULED" },
      { id: "r-cov", siteId: coveredSite.id, shiftDate: "2026-12-28", shiftType: "NIGHT", assignedGuardId: "g-cov", status: "CLOCKED_IN" },
      // Fatigued guard worked DAY shift on 2026-12-28
      { id: "r-prev", siteId: "site-other", shiftDate: "2026-12-28", shiftType: "DAY", assignedGuardId: "g-fatigued", status: "CLOCKED_IN" },
    ];

    const nowAfterGrace = new Date(2026, 11, 28, 18, 20, 0);
    const checkInTime = new Date(2026, 11, 28, 18, 5, 0).toISOString();

    const guards: Guard[] = [
      makeGuard({ id: "g-region-only", name: "Region Unarmed", zoneId: "zone-kololo", regionId: "reg-central", specialization: "UNARMED" }),
      makeGuard({ id: "g-perfect", name: "Perfect Match", zoneId: "zone-nakawa", regionId: "reg-central", specialization: "ARMED" }),
      makeGuard({ id: "g-zone-unarmed", name: "Zone Unarmed", zoneId: "zone-nakawa", regionId: "reg-central", specialization: "UNARMED" }),
      makeGuard({ id: "g-fatigued", name: "Fatigued Guard", zoneId: "zone-nakawa", regionId: "reg-central", specialization: "ARMED" }),
      makeGuard({ id: "g-inactive", name: "Inactive Guard", active: false, zoneId: "zone-nakawa" }),
      makeGuard({ id: "g-pending", name: "Pending Vetting", policeVettingStatus: "PENDING", zoneId: "zone-nakawa" }),
      makeGuard({ id: "g-other-region", name: "Far Armed", zoneId: "zone-mbarara", regionId: "reg-west", specialization: "ARMED" }),
    ];

    const result = findEmptyPostsForRescue(
      [site, coveredSite],
      roster,
      [{ siteId: coveredSite.id, timestampUtc: checkInTime }],
      guards,
      nowAfterGrace,
    );

    expect(result).toHaveLength(1);
    expect(result[0].site.id).toBe(site.id);
    expect(result[0].minutesPastStart).toBe(20);

    const rankedIds = result[0].rankedStandbyGuards.map((r) => r.guard.id);
    expect(rankedIds).toEqual(["g-perfect", "g-zone-unarmed", "g-region-only", "g-other-region"]);
  });
});

describe("V4.3.0 (b) Digital Occurrence Book hash-chain integrity", () => {
  it("formats sequential OB numbers and detects intact vs tampered chains", async () => {
    const ob1Number = formatObNumber("2026-12-28T07:00:00.000Z", 1);
    expect(ob1Number).toBe("OB-20261228-001");

    const base1 = {
      id: "ob-1",
      siteId: "site-1",
      obNumber: ob1Number,
      entryType: "CHECK_IN" as const,
      recordedById: "g-1",
      recordedByName: "Musa Okello",
      summary: "Morning gate check-in verified",
      prevEntryHash: OB_GENESIS_PREV_HASH,
      occurredAtUtc: "2026-12-28T07:00:00.000Z",
    };
    const hash1 = await computeObEntryHash(base1);
    const e1: OccurrenceBookEntry = { ...base1, entryHash: hash1, syncedAtUtc: null };

    const ob2Number = formatObNumber("2026-12-28T10:30:00.000Z", 2);
    const base2 = {
      id: "ob-2",
      siteId: "site-1",
      obNumber: ob2Number,
      entryType: "INCIDENT" as const,
      recordedById: "sup-1",
      recordedByName: "Duty Supervisor",
      summary: "Perimeter light bulb reported out",
      prevEntryHash: hash1,
      occurredAtUtc: "2026-12-28T10:30:00.000Z",
    };
    const hash2 = await computeObEntryHash(base2);
    const e2: OccurrenceBookEntry = { ...base2, entryHash: hash2, syncedAtUtc: null };

    const intactCheck = await verifyObChain([e1, e2]);
    expect(intactCheck.intact).toBe(true);
    expect(intactCheck.checkedCount).toBe(2);

    const tamperedSummary = await verifyObChain([
      { ...e1, summary: "Altered entry" },
      e2,
    ]);
    expect(tamperedSummary.intact).toBe(false);
    expect(tamperedSummary.brokenEntryId).toBe("ob-1");

    const brokenLink = await verifyObChain([
      e1,
      { ...e2, prevEntryHash: "WRONG_PREV" },
    ]);
    expect(brokenLink.intact).toBe(false);
    expect(brokenLink.brokenEntryId).toBe("ob-2");
  });

  it("handles +00:00 Postgres timestamp formatting and multi-device GENESIS chains without false tamper alerts", async () => {
    const device1Base = {
      id: "ob-d1-1",
      siteId: "site-1",
      obNumber: formatObNumber("2026-12-28T07:00:00.000Z", 1),
      entryType: "CHECK_IN" as const,
      recordedById: "g-1",
      recordedByName: "Guard A",
      summary: "Gate opened",
      prevEntryHash: OB_GENESIS_PREV_HASH,
      occurredAtUtc: "2026-12-28T07:00:00.000Z",
    };
    const e1: OccurrenceBookEntry = {
      ...device1Base,
      entryHash: await computeObEntryHash(device1Base),
      // Simulate Postgres returning +00:00 format after round-trip sync.
      occurredAtUtc: "2026-12-28T07:00:00+00:00",
      syncedAtUtc: "2026-12-28T07:01:00.000Z",
    };

    const device2Base = {
      id: "ob-d2-1",
      siteId: "site-1",
      obNumber: formatObNumber("2026-12-28T08:00:00.000Z", 1),
      entryType: "CHECK_IN" as const,
      recordedById: "g-2",
      recordedByName: "Guard B",
      summary: "Second device offline log",
      prevEntryHash: OB_GENESIS_PREV_HASH,
      occurredAtUtc: "2026-12-28T08:00:00+00:00",
    };
    const e2: OccurrenceBookEntry = {
      ...device2Base,
      entryHash: await computeObEntryHash(device2Base),
      syncedAtUtc: "2026-12-28T08:01:00.000Z",
    };

    const result = await verifyObChain([e1, e2]);
    expect(result.intact).toBe(true);
    expect(result.checkedCount).toBe(2);
  });
});

describe("V4.3.0 (c) Verifiable QR Service Certificate payload", () => {
  it("generates deterministic ZAMUCERT QR payload and changes hash when metrics change", async () => {
    const input = {
      companyId: "comp-abc",
      clientId: "client-xyz",
      clientName: "Kampala Retail Group",
      periodLabel: "2026-12",
      sitesCovered: ["Ntinda Plaza", "Kololo Annex"],
      scheduledShifts: 60,
      verifiedShifts: 57,
      patrolRatePercent: 95,
      approvedIncidentCount: 2,
    };

    const cert1 = await buildServiceCertificatePayload(input);
    const cert2 = await buildServiceCertificatePayload(input);
    const certChanged = await buildServiceCertificatePayload({ ...input, verifiedShifts: 50, patrolRatePercent: 83 });

    expect(cert1.verificationHash).toBe(cert2.verificationHash);
    expect(cert1.qrPayload).toBe(`ZAMUCERT|comp-abc|client-xyz|2026-12|${cert1.shortHash}`);
    expect(cert1.shortHash).toHaveLength(12);
    expect(certChanged.verificationHash).not.toBe(cert1.verificationHash);
  });
});

describe("V4.3.0 (d) Profit per Site net margin math", () => {
  it("computes revenue minus wages, double-shift overtime, and kit overhead with health flags", () => {
    const healthySite = makeSite({
      id: "s-healthy",
      name: "Healthy Mall",
      monthlyRateUgx: 1500000,
      monthlyGuardWageCostUgx: 350000,
      monthlyKitOverheadUgx: 35000,
    });
    const lossSite = makeSite({
      id: "s-loss",
      name: "Loss Depot",
      monthlyRateUgx: 600000,
      monthlyGuardWageCostUgx: 350000,
      monthlyKitOverheadUgx: 35000,
    });

    const rosters: RosterAssignment[] = [
      // Healthy Mall: 2 guards, 1 double shift by g-a on 2026-12-01 (DAY -> NIGHT)
      { id: "h1", siteId: "s-healthy", shiftDate: "2026-12-01", shiftType: "DAY", assignedGuardId: "g-a", status: "CLOCKED_IN" },
      { id: "h2", siteId: "s-healthy", shiftDate: "2026-12-01", shiftType: "NIGHT", assignedGuardId: "g-a", status: "CLOCKED_IN" },
      { id: "h3", siteId: "s-healthy", shiftDate: "2026-12-02", shiftType: "DAY", assignedGuardId: "g-b", status: "CLOCKED_IN" },
      // Loss Depot: 2 guards, 0 double shifts
      { id: "l1", siteId: "s-loss", shiftDate: "2026-12-01", shiftType: "DAY", assignedGuardId: "g-c", status: "CLOCKED_IN" },
      { id: "l2", siteId: "s-loss", shiftDate: "2026-12-01", shiftType: "NIGHT", assignedGuardId: "g-d", status: "CLOCKED_IN" },
    ];

    const rows = computeSiteProfitability([healthySite, lossSite], rosters, "2026-12");
    expect(rows).toHaveLength(2);

    // Loss site sorted first
    expect(rows[0].siteId).toBe("s-loss");
    expect(rows[0].totalWageCostUgx).toBe(700000);
    expect(rows[0].overtimeCostUgx).toBe(0);
    expect(rows[0].kitOverheadUgx).toBe(35000);
    expect(rows[0].totalCostUgx).toBe(735000);
    expect(rows[0].netMarginUgx).toBe(-135000);
    expect(rows[0].health).toBe("LOSS");

    const healthy = rows[1];
    expect(healthy.siteId).toBe("s-healthy");
    expect(healthy.assignedGuardsCount).toBe(2);
    expect(healthy.doubleShiftCount).toBe(1);
    const expectedOt = Math.round((350000 / 30) * 1.5);
    expect(healthy.overtimeCostUgx).toBe(expectedOt);
    expect(healthy.netMarginUgx).toBe(1500000 - (700000 + expectedOt + 35000));
    expect(healthy.health).toBe("HEALTHY");
  });
});
