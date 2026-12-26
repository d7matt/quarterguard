import type { CheckInInput, Guard, Site } from "../types/domain";

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

export function validateCheckInInput(input: CheckInInput, sites: Site[], guards: Guard[]): ValidationResult {
  const errors: string[] = [];
  const site = sites.find((s) => s.id === input.siteId);
  const guard = guards.find((g) => g.id === input.guardId);
  if (!site) errors.push("Unknown site.");
  if (!guard) errors.push("Unknown guard.");
  if (!input.timestampUtc || Number.isNaN(Date.parse(input.timestampUtc))) errors.push("Invalid timestamp.");
  const ts = Date.parse(input.timestampUtc);
  if (!Number.isNaN(ts) && ts > Date.now() + 5 * 60 * 1000) errors.push("Timestamp is too far in the future.");
  if (!["ALL_CLEAR", "INCIDENT", "RELIEF_LATE"].includes(input.status)) errors.push("Invalid status.");
  if (!["GPS", "MANUAL"].includes(input.locationMethod)) errors.push("Invalid location method.");
  if (input.locationMethod === "GPS") {
    if (!input.gps) errors.push("GPS location is required when method is GPS.");
    else {
      if (input.gps.lat < -90 || input.gps.lat > 90) errors.push("GPS latitude out of range.");
      if (input.gps.lng < -180 || input.gps.lng > 180) errors.push("GPS longitude out of range.");
    }
  } else {
    if (!input.manualLocation?.label?.trim()) errors.push("Manual location label is required.");
  }
  if ((input.status === "INCIDENT" || input.status === "RELIEF_LATE") && !input.notes?.trim()) {
    errors.push("Notes are required for INCIDENT or RELIEF_LATE.");
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

export function isDuplicateWarning(
  candidate: { siteId: string; guardId: string; timestampUtc: string },
  existing: { siteId: string; guardId: string; timestampUtc: string }[],
  windowMinutes = 2,
): boolean {
  const t = Date.parse(candidate.timestampUtc);
  return existing.some((log) => {
    if (log.siteId !== candidate.siteId || log.guardId !== candidate.guardId) return false;
    const diff = Math.abs(Date.parse(log.timestampUtc) - t);
    return diff <= windowMinutes * 60 * 1000;
  });
}