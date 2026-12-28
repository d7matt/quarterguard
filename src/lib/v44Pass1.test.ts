import { describe, it, expect } from "vitest";
import {
  formatMaintenanceAlert,
  getFacilityCheckIssues,
  hasMaintenanceAlert,
} from "./facilityChecks";
import {
  buildGuardVerificationUrl,
  normalizeRpcGuardBadgePayload,
  readVerifyGuardIdFromSearch,
  toPublicGuardBadgePayload,
} from "./guardBadge";
import type { Guard } from "../types/domain";

const sampleGuard: Guard = {
  id: "guard-001",
  name: "Okello James",
  badgeForceId: "F-1024",
  role: "SUPERVISOR",
  specialization: "ARMED",
  phone: "+256700123456",
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  schemaVersion: 1,
  pinSalt: "secret-salt",
  pinHash: "secret-hash",
  nin: "CM900012345678",
  policeVettingStatus: "VERIFIED",
  nssfNumber: "NSSF-99887766",
};

describe("Facility Care Checklists (V4.4.0 Pass 1)", () => {
  it("reports no issues when all five checks pass", () => {
    const flags = {
      generatorFuelOk: true,
      perimeterLightsOk: true,
      fireExtinguisherOk: true,
      waterTankOk: true,
      gateLocksOk: true,
    };

    expect(getFacilityCheckIssues(flags)).toEqual([]);
    expect(hasMaintenanceAlert(flags)).toBe(false);
    expect(formatMaintenanceAlert(flags)).toBe("All facility checks OK");
  });

  it("flags a Maintenance Alert with labels for every unchecked item", () => {
    const flags = {
      generatorFuelOk: false,
      perimeterLightsOk: true,
      fireExtinguisherOk: false,
      waterTankOk: true,
      gateLocksOk: false,
    };

    expect(getFacilityCheckIssues(flags)).toEqual([
      "Generator / Fuel",
      "Fire Extinguisher",
      "Gate Locks",
    ]);
    expect(hasMaintenanceAlert(flags)).toBe(true);
    expect(formatMaintenanceAlert(flags)).toBe(
      "Maintenance Alert: Generator / Fuel, Fire Extinguisher, Gate Locks",
    );
  });
});

describe("Public Guard Verification QR Badge (V4.4.0 Pass 1)", () => {
  it("builds and parses public verification URLs cleanly", () => {
    const url = buildGuardVerificationUrl("guard 001", "https://vercel.app/");
    expect(url).toBe("https://vercel.app/?verifyGuard=guard%20001");
    expect(readVerifyGuardIdFromSearch("?verifyGuard=guard%20001")).toBe("guard 001");
    expect(readVerifyGuardIdFromSearch("?tab=dashboard")).toBeNull();
  });

  it("builds a sanitized local payload with zero NIN, NSSF, phone, PIN, or pay fields", () => {
    const payload = toPublicGuardBadgePayload(sampleGuard, "Askari Security Ltd");

    expect(payload).toEqual({
      guardId: "guard-001",
      verified: true,
      active: true,
      name: "Okello James",
      forceNumber: "F-1024",
      specialization: "ARMED",
      careerRank: "Supervisor",
      vettingStatus: "VERIFIED",
      companyName: "Askari Security Ltd",
    });

    const keys = Object.keys(payload);
    for (const forbidden of [
      "nin",
      "nssfNumber",
      "nssf",
      "phone",
      "pinSalt",
      "pinHash",
      "basePayUgx",
      "netPayUgx",
      "payeTaxUgx",
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("marks inactive or unvetted guards as not verified", () => {
    const inactive = toPublicGuardBadgePayload({ ...sampleGuard, active: false });
    expect(inactive.verified).toBe(false);
    expect(inactive.active).toBe(false);

    const pending = toPublicGuardBadgePayload({
      ...sampleGuard,
      policeVettingStatus: "PENDING",
    });
    expect(pending.verified).toBe(false);
    expect(pending.vettingStatus).toBe("PENDING");
  });

  it("normalizes verify_guard_badge RPC response using an allowlist", () => {
    const normalized = normalizeRpcGuardBadgePayload(
      {
        guard_id: "g-99",
        full_name: "Namukasa Grace",
        force_number: "F-2048",
        specialization: "vip_cpo",
        role: "DUTY_OFFICER",
        is_active: true,
        police_vetting_status: "VERIFIED",
        company_name: "QuarterGuard Demo",
        nin: "SHOULD-NEVER-LEAK",
        nssf_number: "SHOULD-NEVER-LEAK",
        net_pay_ugx: 900000,
      },
      "fallback-id",
    );

    expect(normalized).toEqual({
      guardId: "g-99",
      verified: true,
      active: true,
      name: "Namukasa Grace",
      forceNumber: "F-2048",
      specialization: "VIP_CPO",
      careerRank: "Duty Officer",
      vettingStatus: "VERIFIED",
      companyName: "QuarterGuard Demo",
    });
    expect(JSON.stringify(normalized)).not.toContain("SHOULD-NEVER-LEAK");
    expect(JSON.stringify(normalized)).not.toContain("900000");
  });
});
