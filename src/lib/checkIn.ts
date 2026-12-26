/**
 * Patrol check-in validation and duplicate-warning helpers (pure logic).
 */

import type { CheckInInput, CheckInLog, CheckInStatus, GpsLocation, ManualLocation, Site, Guard } from "../types/domain";

export const CHECK_IN_STATUSES: CheckInStatus[] = ["ALL_CLEAR", "INCIDENT", "RELIEF_LATE"];
export const LOCATION_METHODS = ["GPS", "MANUAL"] as const;

const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000; // 5 minutes clock skew
const DUPLICATE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function isValidUtcTimestamp(value: string): boolean {
  if (typeof value !== "string" || value.trim() === "") return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  // Must be ISO-ish UTC (ends with Z or has offset). Accept any parseable ISO.
  return true;
}

function isValidGps(gps: GpsLocation): boolean {
  if (!gps || typeof gps !== "object") return false;
  if (typeof gps.lat !== "number" || typeof gps.lng !== "number") return false;
  if (gps.lat < -90 || gps.lat > 90) return false;
  if (gps.lng < -180 || gps.lng > 180) return false;
  if (gps.accuracyMeters !== undefined && (typeof gps.accuracyMeters !== "number" || gps.accuracyMeters < 0)) return false;
  if (gps.capturedAt !== undefined && !isValidUtcTimestamp(gps.capturedAt)) return false;
  return true;
}

function isValidManual(manual: ManualLocation): boolean {
  if (!manual || typeof manual !== "object") return false;
  if (typeof manual.label !== "string" || manual.label.trim() === "") return false;
  if (manual.note !== undefined && typeof manual.note !== "string") return false;
  return true;
}

export function validateCheckInInput(
  input: CheckInInput,
  sites: Site[],
  guards: Guard[],
  now: Date = new Date(),
): ValidationResult {
  const errors: string[] = [];

  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Check-in input is required."] };
  }

  // siteId required and must exist
  if (!input.siteId || typeof input.siteId !== "string") {
    errors.push("siteId is required.");
  } else if (!sites.some((s) => s.id === input.siteId)) {
    errors.push("siteId must refer to an existing site.");
  }

  // guardId required and must exist
  if (!input.guardId || typeof input.guardId !== "string") {
    errors.push("guardId is required.");
  } else if (!guards.some((g) => g.id === input.guardId)) {
    errors.push("guardId must refer to an existing guard.");
  }

  // timestamp valid UTC, not too far in future
  if (!isValidUtcTimestamp(input.timestampUtc)) {
    errors.push("timestampUtc must be a valid ISO 8601 UTC timestamp.");
  } else {
    const ts = new Date(input.timestampUtc).getTime();
    if (ts > now.getTime() + MAX_FUTURE_SKEW_MS) {
      errors.push("timestampUtc is too far in the future.");
    }
  }

  // status enum
  if (!CHECK_IN_STATUSES.includes(input.status)) {
    errors.push("status must be ALL_CLEAR, INCIDENT, or RELIEF_LATE.");
  }

  // locationMethod enum
  if (!LOCATION_METHODS.includes(input.locationMethod)) {
    errors.push("locationMethod must be GPS or MANUAL.");
  }

  // GPS/manual shape validation
  if (input.locationMethod === "GPS") {
    if (!input.gps) {
      errors.push("gps is required when locationMethod is GPS.");
    } else if (!isValidGps(input.gps)) {
      errors.push("gps coordinates are invalid.");
    }
  } else if (input.locationMethod === "MANUAL") {
    if (!input.manualLocation) {
      errors.push("manualLocation is required when locationMethod is MANUAL.");
    } else if (!isValidManual(input.manualLocation)) {
      errors.push("manualLocation label is required.");
    }
  }

  // Notes required for INCIDENT / RELIEF_LATE
  if ((input.status === "INCIDENT" || input.status === "RELIEF_LATE") && (!input.notes || input.notes.trim() === "")) {
    errors.push("notes are required for INCIDENT and RELIEF_LATE.");
  }

  if (!input.source || !["QR", "MANUAL_SITE", "MANUAL_CODE"].includes(input.source)) {
    errors.push("source must be QR, MANUAL_SITE, or MANUAL_CODE.");
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Returns true when an existing log from the same guard and site was created
 * within the last 2 minutes (duplicate warning, override allowed).
 */
export function isDuplicateCheckIn(
  candidate: Pick<CheckInInput, "siteId" | "guardId" | "timestampUtc">,
  existingLogs: CheckInLog[],
  now: Date = new Date(),
): boolean {
  const candidateTime = new Date(candidate.timestampUtc).getTime();
  const refTime = Number.isNaN(candidateTime) ? now.getTime() : candidateTime;
  return existingLogs.some((log) => {
    if (log.siteId !== candidate.siteId || log.guardId !== candidate.guardId) return false;
    const logTime = new Date(log.timestampUtc).getTime();
    if (Number.isNaN(logTime)) return false;
    return Math.abs(refTime - logTime) <= DUPLICATE_WINDOW_MS;
  });
}