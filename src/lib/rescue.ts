/**
 * 18:15 Empty Post Rescue (V4.3.0).
 *
 * Pure helpers to detect active sites with a scheduled shift that have zero
 * check-ins/handovers past the shift grace window (18:15 night / 06:30 day),
 * and rank eligible, active, non-fatigued standby guards for rapid dispatch.
 */

import type { CheckInLog, Guard, GuardSpecialization, PatrolEvent, RosterAssignment, ShiftType, Site } from "../types/domain";
import { checkDeploymentEligibility } from "./roster";

export type RescueEventLike = Pick<CheckInLog, "siteId" | "timestampUtc"> | Pick<PatrolEvent, "siteId" | "deviceTimestampUtc">;

export interface RankedStandbyGuard {
  guard: Guard;
  score: number;
  zoneMatch: boolean;
  regionMatch: boolean;
  specializationMatch: boolean;
  matchReasons: string[];
}

export interface EmptyPostRescueItem {
  site: Site;
  assignment: RosterAssignment;
  shiftDate: string;
  shiftType: ShiftType;
  shiftStartTime: string;
  graceMinutes: number;
  minutesPastStart: number;
  rankedStandbyGuards: RankedStandbyGuard[];
}

export interface RescueOptions {
  /** When true, inspect scheduled posts even before the 18:15 / 06:30 grace window. */
  preview?: boolean;
}

const NIGHT_GRACE_MINUTES = 15; // 18:00 + 15m = 18:15
const DAY_GRACE_MINUTES = 30;   // 06:00 + 30m = 06:30

function formatLocalDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getPreviousShift(shiftDate: string, shiftType: ShiftType): { shiftDate: string; shiftType: ShiftType } {
  if (shiftType === "NIGHT") {
    return { shiftDate, shiftType: "DAY" };
  }
  const [y, m, d] = shiftDate.split("-").map(Number);
  const prev = new Date(y, m - 1, d);
  prev.setDate(prev.getDate() - 1);
  return { shiftDate: formatLocalDate(prev), shiftType: "NIGHT" };
}

function parseShiftStart(shiftDate: string, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const [year, month, day] = shiftDate.split("-").map(Number);
  return new Date(year, month - 1, day, h || 0, m || 0, 0, 0);
}

function getEventTimestampMs(ev: RescueEventLike): number {
  const iso = "timestampUtc" in ev ? ev.timestampUtc : ev.deviceTimestampUtc;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Pure check for whether a guard worked the immediately preceding shift.
 */
export function isGuardFatigued(
  guardId: string,
  rosterAssignments: RosterAssignment[],
  shiftDate: string,
  shiftType: ShiftType,
): boolean {
  const prev = getPreviousShift(shiftDate, shiftType);
  return rosterAssignments.some(
    (r) =>
      r.assignedGuardId === guardId &&
      r.shiftDate === prev.shiftDate &&
      r.shiftType === prev.shiftType &&
      (r.status === "CLOCKED_IN" || r.status === "LATE" || r.status === "REPLACED"),
  );
}

/**
 * Ranks eligible, active, non-fatigued standby guards for an uncovered post.
 * Priority: zoneId match > regionId match > specialization match > designated standby.
 */
export function rankStandbyGuards(
  site: Site,
  assignment: RosterAssignment,
  rosterAssignments: RosterAssignment[],
  guards: Guard[],
  shiftDate: string,
  shiftType: ShiftType,
): RankedStandbyGuard[] {
  const requiredSpec: GuardSpecialization = site.requiredSpecialization ?? (site.postType === "ARMED" ? "ARMED" : "UNARMED");

  const alreadyWorkingThisShift = new Set(
    rosterAssignments
      .filter(
        (r) =>
          r.id !== assignment.id &&
          r.shiftDate === shiftDate &&
          r.shiftType === shiftType &&
          (r.status === "CLOCKED_IN" || r.status === "LATE" || r.status === "REPLACED"),
      )
      .map((r) => r.assignedGuardId),
  );

  const candidates: RankedStandbyGuard[] = [];

  for (const guard of guards) {
    if (!guard.active) continue;
    if (!guard.standbyAvailable) continue;
    if (guard.role === "CLIENT") continue;
    if (guard.id === assignment.assignedGuardId) continue;
    if (alreadyWorkingThisShift.has(guard.id)) continue;

    // Exclude guards with pending/expired police vetting
    const eligibility = checkDeploymentEligibility(guard);
    if (!eligibility.eligible) continue;

    // Exclude fatigued guards (worked the immediately preceding shift)
    if (isGuardFatigued(guard.id, rosterAssignments, shiftDate, shiftType)) continue;

    const zoneMatch = Boolean(site.zoneId && guard.zoneId && site.zoneId === guard.zoneId);
    const regionMatch = Boolean(site.regionId && guard.regionId && site.regionId === guard.regionId);
    const guardSpec: GuardSpecialization = guard.specialization ?? "UNARMED";
    const specializationMatch = guardSpec === requiredSpec;

    let score = 0;
    const matchReasons: string[] = [];

    if (zoneMatch) {
      score += 100;
      matchReasons.push("Same Zone");
    }
    if (regionMatch) {
      score += 50;
      matchReasons.push("Same Region");
    }
    if (specializationMatch) {
      score += 40;
      matchReasons.push(requiredSpec.replace(/_/g, " "));
    }
    if (assignment.standbyGuardId && assignment.standbyGuardId === guard.id) {
      score += 20;
      matchReasons.push("Designated Standby");
    }

    candidates.push({
      guard,
      score,
      zoneMatch,
      regionMatch,
      specializationMatch,
      matchReasons,
    });
  }

  return candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.guard.name.localeCompare(b.guard.name);
  });
}

/**
 * Finds active sites with a scheduled shift that have zero check-ins / handovers
 * past the shift grace window (>= 18:15 night shift, >= 06:30 day shift).
 */
export function findEmptyPostsForRescue(
  sites: Site[],
  rosterAssignments: RosterAssignment[],
  patrolEvents: RescueEventLike[],
  guards: Guard[],
  nowLocal: Date,
  options: RescueOptions = {},
): EmptyPostRescueItem[] {
  const hour = nowLocal.getHours();
  const shiftType: ShiftType = hour >= 6 && hour < 18 ? "DAY" : "NIGHT";

  const shiftDateDate = new Date(nowLocal.getTime());
  if (shiftType === "NIGHT" && hour < 6) {
    shiftDateDate.setDate(shiftDateDate.getDate() - 1);
  }
  const shiftDate = formatLocalDate(shiftDateDate);
  const graceMinutes = shiftType === "NIGHT" ? NIGHT_GRACE_MINUTES : DAY_GRACE_MINUTES;

  const emptyPosts: EmptyPostRescueItem[] = [];

  for (const site of sites) {
    if (!site.active) continue;

    const existingAssignment = rosterAssignments.find(
      (r) => r.siteId === site.id && r.shiftDate === shiftDate && r.shiftType === shiftType,
    );
    // Skip posts that have already been rescued/replaced.
    if (existingAssignment && existingAssignment.status === "REPLACED") continue;

    const assignment: RosterAssignment = existingAssignment ?? {
      id: `unassigned-${site.id}-${shiftDate}-${shiftType}`,
      siteId: site.id,
      shiftDate,
      shiftType,
      assignedGuardId: "unassigned",
      status: "ABSENT",
    };

    const shiftStartTime =
      shiftType === "NIGHT"
        ? site.nightShiftStart || "18:00"
        : site.dayShiftStart || "06:00";

    const shiftStartDate = parseShiftStart(shiftDate, shiftStartTime);
    const diffMinutes = Math.floor((nowLocal.getTime() - shiftStartDate.getTime()) / 60000);

    // V4.9.2: Respect per-site paradeCutoffLocal for evening/night posts (default 18:15).
    let effectiveGraceMinutes = graceMinutes;
    if (shiftType === "NIGHT" && site.paradeCutoffLocal && /^\d{2}:\d{2}$/.test(site.paradeCutoffLocal)) {
      const cutoffDate = parseShiftStart(shiftDate, site.paradeCutoffLocal);
      const customDiff = Math.round((cutoffDate.getTime() - shiftStartDate.getTime()) / 60000);
      effectiveGraceMinutes = Math.max(0, customDiff);
      if (!options.preview && nowLocal.getTime() < cutoffDate.getTime()) continue;
    } else if (!options.preview && diffMinutes < graceMinutes) {
      continue;
    }

    // Allow check-ins up to 30 minutes before shift start as early handover.
    const windowStartMs = shiftStartDate.getTime() - 30 * 60 * 1000;
    const windowEndMs = nowLocal.getTime() + 60 * 1000;

    const hasCheckIn = patrolEvents.some((ev) => {
      if (ev.siteId !== site.id) return false;
      const t = getEventTimestampMs(ev);
      return t >= windowStartMs && t <= windowEndMs;
    });

    if (hasCheckIn) continue;

    const rankedStandbyGuards = rankStandbyGuards(
      site,
      assignment,
      rosterAssignments,
      guards,
      shiftDate,
      shiftType,
    );

    emptyPosts.push({
      site,
      assignment,
      shiftDate,
      shiftType,
      shiftStartTime,
      graceMinutes: effectiveGraceMinutes,
      minutesPastStart: Math.max(0, diffMinutes),
      rankedStandbyGuards,
    });
  }

  return emptyPosts.sort((a, b) => b.minutesPastStart - a.minutesPastStart);
}
