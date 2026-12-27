import { expect, test, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import {
  calculateMinutesLate,
  generateRosterForDate,
  recordClockIn,
  checkParadeStatus,
  assignStandbyReplacement,
  computeVerifiedGuardDays,
  checkDeploymentEligibility,
} from "./roster";
import { createSite } from "../storage/repositories/sites";
import { createGuard } from "../storage/repositories/guards";
import { resetAllData } from "../storage/dataService";

beforeEach(async () => {
  await resetAllData();
});

test("late clock-in calculation", () => {
  const shiftDate = "2026-12-25";
  const scheduled = "18:00";
  
  // Exactly on time
  const onTime = new Date("2026-12-25T18:00:00");
  expect(calculateMinutesLate(shiftDate, scheduled, onTime)).toBe(0);

  // 20 minutes late
  const late = new Date("2026-12-25T18:20:00");
  expect(calculateMinutesLate(shiftDate, scheduled, late)).toBe(20);

  // Early clock-in (should return 0)
  const early = new Date("2026-12-25T17:50:00");
  expect(calculateMinutesLate(shiftDate, scheduled, early)).toBe(0);
});

test("roster generation, clock-in, and standby replacement", async () => {
  const site = await createSite({
    name: "Test Site A",
    clientName: "Client A",
    clientId: "comp-a",
    areaZone: "Zone A",
    checkInIntervalMinutes: 30,
    gateCode: "GATE-001",
    gateQrPayload: "AP1|GATE-001",
    lat: 0.3,
    lng: 32.5,
    nightShiftStart: "18:00",
  });

  const guard1 = await createGuard({
    name: "Guard One",
    badgeForceId: "G-001",
    role: "GUARD",
    standbyAvailable: false,
  });

  const standbyGuard = await createGuard({
    name: "Standby Guard",
    badgeForceId: "G-STBY",
    role: "GUARD",
    standbyAvailable: true,
  });

  const shiftDate = "2026-12-25";
  const rosters = await generateRosterForDate(shiftDate, "NIGHT");
  expect(rosters.length).toBe(1);
  expect(rosters[0].siteId).toBe(site.id);
  expect(rosters[0].status).toBe("SCHEDULED");

  // Record clock in 25 minutes late (>15 mins => LATE)
  const clockInTime = new Date("2026-12-25T18:25:00");
  const recorded = await recordClockIn(site.id, guard1.id, clockInTime, "evt-001", "18:00");
  expect(recorded).toBeDefined();
  expect(recorded?.status).toBe("LATE");
  expect(recorded?.minutesLate).toBe(25);
  expect(recorded?.clockInEventId).toBe("evt-001");

  // Assign standby replacement
  const replaced = await assignStandbyReplacement(rosters[0].id, standbyGuard.id);
  expect(replaced?.assignedGuardId).toBe(standbyGuard.id);
  expect(replaced?.status).toBe("REPLACED");
});

test("empty-post detection at parade", async () => {
  await createSite({
    name: "Test Site B",
    clientName: "Client B",
    clientId: "comp-b",
    areaZone: "Zone B",
    checkInIntervalMinutes: 30,
    gateCode: "GATE-002",
    gateQrPayload: "AP1|GATE-002",
    lat: 0.3,
    lng: 32.5,
    nightShiftStart: "18:00",
  });

  await createGuard({
    name: "Guard Two",
    badgeForceId: "G-002",
    role: "GUARD",
  });

  const shiftDate = "2026-12-25";
  await generateRosterForDate(shiftDate, "NIGHT");

  // Check parade status at 18:20 (before 18:30 threshold) - should remain SCHEDULED
  const earlyCheck = new Date("2026-12-25T18:20:00");
  const flaggedEarly = await checkParadeStatus(earlyCheck);
  expect(flaggedEarly.length).toBe(0);

  // Check parade status at 18:35 (past 18:30 threshold) - should flag ABSENT
  const paradeTime = new Date("2026-12-25T18:35:00");
  const flagged = await checkParadeStatus(paradeTime);
  expect(flagged.length).toBe(1);
  expect(flagged[0].status).toBe("ABSENT");
});

test("compute verified guard-days for invoice proof", async () => {
  const site = await createSite({
    name: "Test Site C",
    clientName: "Client C",
    clientId: "comp-c",
    areaZone: "Zone C",
    checkInIntervalMinutes: 30,
    gateCode: "GATE-003",
    gateQrPayload: "AP1|GATE-003",
    lat: 0.3,
    lng: 32.5,
  });

  const guard = await createGuard({
    name: "Guard Three",
    badgeForceId: "G-003",
    role: "GUARD",
  });

  const shiftDate = "2026-12-25";
  await generateRosterForDate(shiftDate, "NIGHT");
  
  // Record clock in so status is CLOCKED_IN
  await recordClockIn(site.id, guard.id, new Date("2026-12-25T18:05:00"), "evt-003");

  const guardDays = await computeVerifiedGuardDays("2026-12-25", "2026-12-25");
  expect(guardDays[site.id]).toBe(1);
});

test("deployment eligibility: verified guard is eligible", () => {
  const guard = {
    id: "g1", name: "Guard One", badgeForceId: "G-001", role: "GUARD",
    active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    schemaVersion: 1, pinSalt: "salt", pinHash: "hash",
    policeVettingStatus: "VERIFIED", vettingExpiryDate: "2027-12-31",
    issuedKit: [],
  } as any;
  const elig = checkDeploymentEligibility(guard);
  expect(elig.eligible).toBe(true);
  expect(elig.reason).toBe("ELIGIBLE");
});

test("deployment eligibility: pending vetting is blocked", () => {
  const guard = {
    id: "g2", name: "Guard Two", badgeForceId: "G-002", role: "GUARD",
    active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    schemaVersion: 1, pinSalt: "salt", pinHash: "hash",
    policeVettingStatus: "PENDING",
    issuedKit: [],
  } as any;
  const elig = checkDeploymentEligibility(guard);
  expect(elig.eligible).toBe(false);
  expect(elig.reason).toBe("VETTING_PENDING");
  expect(elig.banner).toContain("🚫");
});

test("deployment eligibility: expired vetting is blocked", () => {
  const guard = {
    id: "g3", name: "Guard Three", badgeForceId: "G-003", role: "GUARD",
    active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    schemaVersion: 1, pinSalt: "salt", pinHash: "hash",
    policeVettingStatus: "EXPIRED", vettingExpiryDate: "2026-01-01",
    issuedKit: [],
  } as any;
  const elig = checkDeploymentEligibility(guard);
  expect(elig.eligible).toBe(false);
  expect(elig.reason).toBe("VETTING_EXPIRED");
  expect(elig.banner).toContain("🚫");
});

test("deployment eligibility: past expiry date blocks even when status is VERIFIED", () => {
  const guard = {
    id: "g4", name: "Guard Four", badgeForceId: "G-004", role: "GUARD",
    active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    schemaVersion: 1, pinSalt: "salt", pinHash: "hash",
    policeVettingStatus: "VERIFIED", vettingExpiryDate: "2020-01-01",
    issuedKit: [],
  } as any;
  const elig = checkDeploymentEligibility(guard);
  expect(elig.eligible).toBe(false);
  expect(elig.reason).toBe("VETTING_EXPIRED");
});
