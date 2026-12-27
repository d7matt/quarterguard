/**
 * Roster & Attendance Helpers (src/lib/roster.ts)
 * - Create tonight's roster from active sites & available guards
 * - Mark guard CLOCKED_IN upon HANDOVER or deployment scan, auto-calculating minutesLate past nightShiftStart / dayShiftStart
 * - Flag EMPTY_AT_PARADE for unassigned or un-clocked posts past 18:30 / 06:30
 * - Assign replacement from standbyAvailable guards
 * - Compute per-site Verified Guard-Days for invoice proof
 */

import type { Guard, RosterAssignment, ShiftType } from "../types/domain";
import { listSites } from "../storage/repositories/sites";
import { listGuards } from "../storage/repositories/guards";
import { listRosterAssignments, createRosterAssignment, updateRosterAssignment } from "../storage/repositories/roster";

export function getShiftDateForTimestamp(date: Date, shiftStartHour = 18): string {
  // If current hour is before shiftStartHour (e.g. 02:00 on Dec 26), it belongs to previous night shift (Dec 25)
  const d = new Date(date.getTime());
  if (d.getHours() < shiftStartHour) {
    d.setDate(d.getDate() - 1);
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function determineShiftType(date: Date, dayStartHour = 6, nightStartHour = 18): ShiftType {
  const hour = date.getHours();
  if (hour >= dayStartHour && hour < nightStartHour) {
    return 'DAY';
  }
  return 'NIGHT';
}

/**
 * Creates tonight's (or given date's) roster from active sites.
 * Assigns guards round-robin if available.
 */
export async function generateRosterForDate(shiftDate: string, shiftType: ShiftType = 'NIGHT'): Promise<RosterAssignment[]> {
  const sites = await listSites();
  const guards = await listGuards();
  const activeSites = sites.filter((s) => s.active);
  const activeGuards = guards.filter((g) => g.active);
  const existingRoster = await listRosterAssignments();

  const created: RosterAssignment[] = [];

  for (let i = 0; i < activeSites.length; i++) {
    const site = activeSites[i];
    const existing = existingRoster.find(
      (r) => r.siteId === site.id && r.shiftDate === shiftDate && r.shiftType === shiftType
    );
    if (existing) continue;

    const assignedGuard = activeGuards[i % activeGuards.length];
    const standbyGuard = activeGuards[(i + 1) % activeGuards.length];

    const newRoster = await createRosterAssignment({
      siteId: site.id,
      shiftDate,
      shiftType,
      assignedGuardId: assignedGuard ? assignedGuard.id : 'unassigned',
      standbyGuardId: standbyGuard ? standbyGuard.id : undefined,
      status: 'SCHEDULED',
    });
    created.push(newRoster);
  }

  return created;
}

/**
 * Calculates minutes late given the shift scheduled start time (e.g. "18:00") and actual clock-in time.
 */
export function calculateMinutesLate(shiftDate: string, scheduledStartTime: string, actualTime: Date): number {
  const [hours, minutes] = scheduledStartTime.split(':').map(Number);
  const scheduled = new Date(`${shiftDate}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`);
  
  const diffMs = actualTime.getTime() - scheduled.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  return diffMins > 0 ? diffMins : 0;
}

/**
 * Marks a guard CLOCKED_IN when a handover or deployment scan occurs, auto-calculating minutesLate.
 */
export async function recordClockIn(
  siteId: string,
  guardId: string,
  actualTime: Date,
  eventId: string,
  shiftStartOverride?: string
): Promise<RosterAssignment | undefined> {
  const shiftDate = getShiftDateForTimestamp(actualTime);
  const shiftType = determineShiftType(actualTime);
  const rosters = await listRosterAssignments();
  
  let roster = rosters.find(
    (r) => r.siteId === siteId && r.shiftDate === shiftDate && r.shiftType === shiftType
  );

  if (!roster) {
    // Create one if missing
    roster = await createRosterAssignment({
      siteId,
      shiftDate,
      shiftType,
      assignedGuardId: guardId,
      status: 'SCHEDULED',
    });
  }

  const sites = await listSites();
  const site = sites.find((s) => s.id === siteId);
  const scheduledStart = shiftStartOverride || (shiftType === 'NIGHT' ? (site?.nightShiftStart || '18:00') : (site?.dayShiftStart || '06:00'));

  const minutesLate = calculateMinutesLate(shiftDate, scheduledStart, actualTime);
  const status = minutesLate > 15 ? 'LATE' : 'CLOCKED_IN';

  const updated = await updateRosterAssignment(roster.id, {
    assignedGuardId: guardId,
    status,
    clockInEventId: eventId,
    minutesLate,
  });

  return updated;
}

/**
 * Flags EMPTY_AT_PARADE for unassigned or un-clocked posts past threshold (e.g. 18:30 for night, 06:30 for day).
 */
export async function checkParadeStatus(currentTime: Date): Promise<RosterAssignment[]> {
  const shiftDate = getShiftDateForTimestamp(currentTime);
  const shiftType = determineShiftType(currentTime);
  const rosters = await listRosterAssignments();
  const currentRosters = rosters.filter((r) => r.shiftDate === shiftDate && r.shiftType === shiftType);

  const hour = currentTime.getHours();
  const minute = currentTime.getMinutes();
  const currentTotalMins = hour * 60 + minute;

  // Threshold: 18:30 (1110 mins) for night shift start or 06:30 (390 mins) for day shift start
  const paradeThresholdMins = shiftType === 'NIGHT' ? (18 * 60 + 30) : (6 * 60 + 30);

  const flagged: RosterAssignment[] = [];

  if (currentTotalMins >= paradeThresholdMins) {
    for (const r of currentRosters) {
      if (r.status === 'SCHEDULED') {
        const updated = await updateRosterAssignment(r.id, {
          status: 'ABSENT',
          minutesLate: currentTotalMins - paradeThresholdMins,
        });
        if (updated) flagged.push(updated);
      }
    }
  }

  return flagged;
}

/**
 * Assigns a replacement from standbyAvailable guards.
 */
export async function assignStandbyReplacement(rosterId: string, replacementGuardId?: string): Promise<RosterAssignment | undefined> {
  const guards = await listGuards();
  let guardToAssign = replacementGuardId;

  if (!guardToAssign) {
    const standbyGuard = guards.find((g) => g.active && g.standbyAvailable);
    if (!standbyGuard) {
      throw new Error("No standby guards available.");
    }
    guardToAssign = standbyGuard.id;
  }

  const updated = await updateRosterAssignment(rosterId, {
    assignedGuardId: guardToAssign,
    status: 'REPLACED',
  });
  return updated;
}

/**
 * Computes per-site Verified Guard-Days for invoice proof.
 */
export async function computeVerifiedGuardDays(startDate: string, endDate: string): Promise<Record<string, number>> {
  const rosters = await listRosterAssignments();
  const filtered = rosters.filter((r) => r.shiftDate >= startDate && r.shiftDate <= endDate);

  const siteGuardDays: Record<string, number> = {};

  for (const r of filtered) {
    if (r.status === 'CLOCKED_IN' || r.status === 'LATE' || r.status === 'REPLACED') {
      siteGuardDays[r.siteId] = (siteGuardDays[r.siteId] || 0) + 1;
    }
  }

  return siteGuardDays;
}

/**
 * Checks if a guard has worked the immediately preceding shift.
 */
export async function checkFatigueRisk(guardId: string, shiftDate: string, shiftType: ShiftType): Promise<{ consecutiveShifts: number; warning: boolean }> {
  const rosters = await listRosterAssignments();
  
  // Previous shift calculation
  let prevDate = shiftDate;
  let prevType: ShiftType = shiftType === 'NIGHT' ? 'DAY' : 'NIGHT';
  if (shiftType === 'DAY') {
    const d = new Date(shiftDate);
    d.setDate(d.getDate() - 1);
    prevDate = d.toISOString().split('T')[0];
  }

  const prevShift = rosters.find(r => 
    r.assignedGuardId === guardId && 
    r.shiftDate === prevDate && 
    r.shiftType === prevType &&
    (r.status === 'CLOCKED_IN' || r.status === 'LATE' || r.status === 'REPLACED')
  );

  if (prevShift) {
    return { consecutiveShifts: 2, warning: true };
  }

  return { consecutiveShifts: 1, warning: false };
}

export async function getGuardShiftStatement(guardId: string, month: string) {
  const rosters = await listRosterAssignments();
  const monthPrefix = month; // e.g., "2026-12"
  const guardRosters = rosters.filter(r => 
    r.assignedGuardId === guardId && 
    r.shiftDate.startsWith(monthPrefix) &&
    (r.status === 'CLOCKED_IN' || r.status === 'LATE' || r.status === 'REPLACED')
  );

  let totalHours = 0;
  let doubleShifts = 0;
  
  // To find double shifts, we check consecutive assignments
  for (let i = 0; i < guardRosters.length; i++) {
    totalHours += 12; // Standard 12h shift
    const r = guardRosters[i];
    
    let nextDate = r.shiftDate;
    let nextType: ShiftType = r.shiftType === 'NIGHT' ? 'DAY' : 'NIGHT';
    if (r.shiftType === 'NIGHT') {
      const d = new Date(r.shiftDate);
      d.setDate(d.getDate() + 1);
      nextDate = d.toISOString().split('T')[0];
    }

    const hasNext = guardRosters.some(nr => nr.shiftDate === nextDate && nr.shiftType === nextType);
    if (hasNext) {
      doubleShifts++;
    }
  }

  return {
    totalHours,
    doubleShifts,
    shiftCount: guardRosters.length,
    shifts: guardRosters
  };
}

/**
 * Deployment eligibility rules (V4 Wave 1).
 *
 * A guard may be assigned to a site only when their police vetting is VERIFIED
 * and the vetting has not expired. If vetting is EXPIRED or PENDING (or has an
 * expiry date in the past), normal assignment is blocked.
 */
export type DeploymentEligibility = {
  eligible: boolean;
  reason: "ELIGIBLE" | "VETTING_PENDING" | "VETTING_EXPIRED";
  banner: string;
  guard: Guard;
};

/**
 * Checks whether a guard is deployment-eligible based on police vetting status
 * and vetting expiry date.
 */
export function checkDeploymentEligibility(guard: Guard): DeploymentEligibility {
  const now = new Date();
  const expiryDate = guard.vettingExpiryDate ? new Date(guard.vettingExpiryDate) : null;
  const isExpired = guard.policeVettingStatus === 'EXPIRED' ||
    (expiryDate != null && expiryDate.getTime() < now.getTime());

  if (guard.policeVettingStatus === 'PENDING') {
    return {
      eligible: false,
      reason: "VETTING_PENDING",
      banner: "🚫 Ineligible — Vetting Pending",
      guard,
    };
  }

  if (isExpired) {
    return {
      eligible: false,
      reason: "VETTING_EXPIRED",
      banner: "🚫 Ineligible — Vetting Expired",
      guard,
    };
  }

  return {
    eligible: true,
    reason: "ELIGIBLE",
    banner: "✓ Eligible — Vetting Verified",
    guard,
  };
}
