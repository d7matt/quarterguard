import { describe, expect, it } from "vitest";
import {
  buildDirectorInviteSql,
  canAccessHqConsole,
  classifyPilotAdoption,
  computeHqPulseMetrics,
} from "./hq";
import type { HqCompanyOverviewRow } from "../types/domain";

function makeRow(overrides: Partial<HqCompanyOverviewRow> = {}): HqCompanyOverviewRow {
  return {
    companyId: "comp-1",
    companyName: "Kampala Shield Security",
    dutyOfficerPhone: "+256700000001",
    clientDeskPhone: "+256700000002",
    planName: "STARTER",
    status: "ACTIVE",
    activePosts: 10,
    postLimit: 25,
    monthlyRatePerPostUgx: 15000,
    expiresAt: "2027-01-20T00:00:00.000Z",
    overdueDays: 0,
    balanceUgx: 0,
    patrols24h: 24,
    incidents24h: 1,
    sitesCount: 10,
    ...overrides,
  };
}

describe("V4.5.0 QuarterGuard HQ helpers", () => {
  it("computes SaaS MRR and executive pulse metrics accurately", () => {
    const rows: HqCompanyOverviewRow[] = [
      // Active paid starter: 10 * 15,000 = 150,000
      makeRow({ companyId: "c1", planName: "STARTER", status: "ACTIVE", activePosts: 10, monthlyRatePerPostUgx: 15000, patrols24h: 20, incidents24h: 1 }),
      // Growth in grace period with balance: 40 * 12,000 = 480,000
      makeRow({ companyId: "c2", planName: "GROWTH", status: "GRACE_PERIOD", activePosts: 40, monthlyRatePerPostUgx: 12000, balanceUgx: 480000, patrols24h: 15, incidents24h: 2 }),
      // Suspended enterprise: excluded from billable posts & MRR, balance still counted
      makeRow({ companyId: "c3", planName: "ENTERPRISE", status: "SUSPENDED", activePosts: 100, monthlyRatePerPostUgx: 10000, balanceUgx: 1000000, patrols24h: 0, incidents24h: 0 }),
      // 14-night pilot: counted in pilots, excluded from billable posts & MRR
      makeRow({ companyId: "c4", planName: "14-NIGHT PILOT", status: "ACTIVE", activePosts: 5, monthlyRatePerPostUgx: 0, patrols24h: 8, incidents24h: 0 }),
    ];

    const pulse = computeHqPulseMetrics(rows);

    expect(pulse.totalActivePsos).toBe(1);
    expect(pulse.totalPilots).toBe(1);
    expect(pulse.totalBillablePosts).toBe(50);
    expect(pulse.projectedMrrUgx).toBe(630000);
    expect(pulse.totalOverdueBalanceUgx).toBe(1480000);
    expect(pulse.patrolVolume24h).toBe(43);
    expect(pulse.incidentVolume24h).toBe(3);
  });

  it("classifies pilot adoption status correctly", () => {
    const now = new Date("2026-12-28T10:00:00.000Z").getTime();

    // No sites yet -> Needs Onboarding Call
    expect(
      classifyPilotAdoption(
        { sitesCount: 0, patrols24h: 0, expiresAt: "2027-01-10T10:00:00.000Z" },
        now,
      ),
    ).toBe("Needs Onboarding Call");

    // Zero patrols after first 3 days -> Needs Onboarding Call
    expect(
      classifyPilotAdoption(
        { sitesCount: 4, patrols24h: 0, expiresAt: "2027-01-05T10:00:00.000Z" },
        now,
      ),
    ).toBe("Needs Onboarding Call");

    // <= 4 days left with usage -> Ready to Invoice
    expect(
      classifyPilotAdoption(
        { sitesCount: 6, patrols24h: 12, expiresAt: "2026-12-31T10:00:00.000Z" },
        now,
      ),
    ).toBe("Ready to Invoice");

    // Healthy pilot with plenty of days left -> Active
    expect(
      classifyPilotAdoption(
        { sitesCount: 5, patrols24h: 18, expiresAt: "2027-01-08T10:00:00.000Z" },
        now,
      ),
    ).toBe("Active");
  });

  it("strictly hides HQ Console routes for non-admin users", () => {
    expect(canAccessHqConsole(null)).toBe(false);
    expect(canAccessHqConsole(undefined)).toBe(false);
    expect(canAccessHqConsole({})).toBe(false);
    expect(canAccessHqConsole({ isPlatformAdmin: false })).toBe(false);
    expect(canAccessHqConsole({ isPlatformAdmin: true })).toBe(true);
  });

  it("generates a director invite SQL snippet with normalized email", () => {
    const sql = buildDirectorInviteSql("comp-abc-123", "Boss@Security.UG");
    expect(sql).toContain("comp-abc-123");
    expect(sql).toContain("boss@security.ug");
    expect(sql).toContain("'DIRECTOR'");
    expect(sql).toContain("is_platform_admin");
  });
});
