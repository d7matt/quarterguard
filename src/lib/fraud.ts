/**
 * Fraud detection rules for patrol check-in events (Wave 1 item 3).
 *
 * Pure, testable logic. Given the current event plus context (previous
 * events, site, device/clock state), it returns which fraud flags apply and
 * whether the event should be blocked.
 *
 * Blocking flags (event must be rejected/reviewed):
 *   GPS_MISSING, MANUAL_LOCATION, MOCK_LOCATION, POOR_GPS_ACCURACY,
 *   OUTSIDE_GEOFENCE, GEOFENCE_AMBIGUOUS, CLOCK_SKEW_DETECTED,
 *   OUT_OF_SEQUENCE_TIME, IMPOSSIBLE_TRAVEL, INVALID_PIN
 *
 * Non-blocking flags (event accepted but flagged for review):
 *   DUPLICATE_SCAN, CLOCK_UNCHECKED, DEVICE_REBOOTED, OUTSIDE_SHIFT,
 *   GUARD_NOT_CONFIRMED
 */

import type { PatrolEvent, Site, FraudFlag } from "../types/domain";

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

export const GPS_MISSING_THRESHOLD_MS = 90_000; // capture sequence must finish within 90s
export const POOR_GPS_ACCURACY_THRESHOLD_M = 50;
export const CLOCK_SKEW_THRESHOLD_MS = 120_000; // 120s
export const OUT_OF_SEQUENCE_THRESHOLD_MS = 5_000; // 5s before previous
export const IMPOSSIBLE_TRAVEL_MIN_DISTANCE_M = 500;
export const IMPOSSIBLE_TRAVEL_MAX_SPEED_KMH = 100;
export const DUPLICATE_SCAN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const BLOCKING_FLAGS: FraudFlag[] = [
  "GPS_MISSING",
  "MANUAL_LOCATION",
  "MOCK_LOCATION",
  "POOR_GPS_ACCURACY",
  "OUTSIDE_GEOFENCE",
  "GEOFENCE_AMBIGUOUS",
  "CLOCK_SKEW_DETECTED",
  "OUT_OF_SEQUENCE_TIME",
  "IMPOSSIBLE_TRAVEL",
];

// ---------------------------------------------------------------------------
// Input / output types
// ---------------------------------------------------------------------------

export interface FraudInputs {
  event: PatrolEvent;
  site: Site | null;
  previousEvent: PatrolEvent | null;
  previousEvents: PatrolEvent[];
  guardConfirmed: boolean;
  clockChecked: boolean;
  referenceTimeMs: number | null; // trusted reference time (e.g. network time)
  captureStartedAtMs: number | null; // when the 90s capture sequence started
  gpsFixReceivedAtMs: number | null; // when the GPS fix arrived
  isManualLocation: boolean;
  isMockLocation: boolean;
}

export interface FraudResult {
  flags: FraudFlag[];
  blocking: boolean;
  reasons: string[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toMs(value: string | null): number | null {
  if (value === null) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function hhmmToMinutes(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

/** Return local minutes since midnight in Africa/Kampala (EAT, UTC+3, no DST). */
function kampalaMinutesOfDay(deviceTimeMs: number): number {
  const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;
  const d = new Date(deviceTimeMs + KAMPALA_OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** True when the Africa/Kampala (UTC+3) time-of-day falls outside [shiftStart, shiftEnd]. */
function isOutsideShift(deviceTimeMs: number, shiftStart: string, shiftEnd: string): boolean | null {
  const start = hhmmToMinutes(shiftStart);
  const end = hhmmToMinutes(shiftEnd);
  if (start === null || end === null) return null;
  const now = kampalaMinutesOfDay(deviceTimeMs);
  if (start < end) {
    return now < start || now >= end;
  }
  // Overnight shift (e.g. 18:00-06:00 or 20:00-06:00).
  return now < start && now >= end;
}

/** Great-circle distance between two points in metres (haversine). */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lng2 - lng1);
  const h =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------------------
// Main evaluation
// ---------------------------------------------------------------------------

export function evaluateFraud(inputs: FraudInputs): FraudResult {
  const {
    event,
    site,
    previousEvent,
    previousEvents,
    guardConfirmed,
    clockChecked,
    referenceTimeMs,
    captureStartedAtMs,
    gpsFixReceivedAtMs,
    isManualLocation,
    isMockLocation,
  } = inputs;

  const flags: FraudFlag[] = [];
  const reasons: string[] = [];

  const add = (flag: FraudFlag, reason: string) => {
    flags.push(flag);
    reasons.push(reason);
  };

  const deviceTimeMs = toMs(event.deviceTimestampUtc) ?? 0;
  const hasGpsFix =
    event.lat !== null && event.lng !== null && event.gpsTimestampUtc !== null;

  // ----- Blocking rules -----

  // GPS_MISSING: no GPS fix at all, or fix took longer than 90s.
  if (!hasGpsFix) {
    add("GPS_MISSING", "No GPS fix captured during the capture sequence.");
  } else if (
    captureStartedAtMs != null &&
    gpsFixReceivedAtMs != null &&
    gpsFixReceivedAtMs - captureStartedAtMs > GPS_MISSING_THRESHOLD_MS
  ) {
    add(
      "GPS_MISSING",
      `GPS fix took ${((gpsFixReceivedAtMs - captureStartedAtMs) / 1000).toFixed(1)}s (> 90s).`,
    );
  }

  // MANUAL_LOCATION: location was entered manually instead of GPS.
  if (isManualLocation) {
    add("MANUAL_LOCATION", "Location was entered manually.");
  }

  // MOCK_LOCATION: mock/spoofed GPS source detected.
  if (isMockLocation) {
    add("MOCK_LOCATION", "Mock or spoofed location detected.");
  }

  // POOR_GPS_ACCURACY: horizontal accuracy worse than 50 m.
  if (hasGpsFix && event.accuracyMeters != null && event.accuracyMeters > POOR_GPS_ACCURACY_THRESHOLD_M) {
    add(
      "POOR_GPS_ACCURACY",
      `GPS accuracy ${event.accuracyMeters}m (> ${POOR_GPS_ACCURACY_THRESHOLD_M}m).`,
    );
  }

  // Geofence rules. d = distanceFromSiteMeters, a = accuracyMeters, r = radius.
  // OUTSIDE_GEOFENCE: d - a > r
  // GEOFENCE_AMBIGUOUS: d > r && d - a <= r
  const hasSiteCoords = site != null && site.lat != null && site.lng != null;
  if (hasSiteCoords && event.distanceFromSiteMeters != null) {
    const d = event.distanceFromSiteMeters;
    const r = site.geofenceRadiusMeters ?? 0;
    const a = event.accuracyMeters ?? 0;
    const margin = d - a;
    if (margin > r) {
      add(
        "OUTSIDE_GEOFENCE",
        `Device ${d}m from site (accuracy ±${a}m) is outside geofence radius ${r}m.`,
      );
    } else if (d > r && margin <= r) {
      add(
        "GEOFENCE_AMBIGUOUS",
        `Device ${d}m from site is within accuracy margin of geofence radius ${r}m.`,
      );
    }
  }

  // CLOCK_SKEW_DETECTED: device clock differs from trusted time by > 120s.
  if (referenceTimeMs != null && Math.abs(deviceTimeMs - referenceTimeMs) > CLOCK_SKEW_THRESHOLD_MS) {
    add(
      "CLOCK_SKEW_DETECTED",
      `Device clock skew ${Math.abs(deviceTimeMs - referenceTimeMs) / 1000}s (> 120s).`,
    );
  }

  // OUT_OF_SEQUENCE_TIME: this event is more than 5s before the previous one.
  if (previousEvent) {
    const prevTimeMs = toMs(previousEvent.deviceTimestampUtc) ?? 0;
    if (prevTimeMs - deviceTimeMs > OUT_OF_SEQUENCE_THRESHOLD_MS) {
      add(
        "OUT_OF_SEQUENCE_TIME",
        `Event is ${(prevTimeMs - deviceTimeMs) / 1000}s before previous event (> 5s).`,
      );
    }
  }

  // IMPOSSIBLE_TRAVEL: more than 500 m away and faster than 100 km/h from prev.
  if (previousEvent && hasGpsFix && previousEvent.lat != null && previousEvent.lng != null) {
    const prevTimeMs = toMs(previousEvent.deviceTimestampUtc) ?? 0;
    const timeDeltaMs = deviceTimeMs - prevTimeMs;
    if (timeDeltaMs > 0) {
      const distanceM = haversineMeters(event.lat!, event.lng!, previousEvent.lat, previousEvent.lng);
      if (distanceM > IMPOSSIBLE_TRAVEL_MIN_DISTANCE_M) {
        // Convert m/ms to km/h: (m / ms) * 3600 = km/h
      const speedKmh = (distanceM / timeDeltaMs) * 3600;
        if (speedKmh > IMPOSSIBLE_TRAVEL_MAX_SPEED_KMH) {
          add(
            "IMPOSSIBLE_TRAVEL",
            `${distanceM.toFixed(0)}m in ${(timeDeltaMs / 1000).toFixed(1)}s = ${speedKmh.toFixed(1)} km/h.`,
          );
        }
      }
    }
  }

  // ----- Non-blocking rules -----

  // DUPLICATE_SCAN: same site + device within 10 minutes.
  const duplicate = previousEvents.some((e) => {
    if (e.siteId !== event.siteId || e.deviceId !== event.deviceId) return false;
    const t = toMs(e.deviceTimestampUtc) ?? 0;
    return Math.abs(deviceTimeMs - t) <= DUPLICATE_SCAN_WINDOW_MS;
  });
  if (duplicate) {
    add("DUPLICATE_SCAN", "Same site and device scanned within 10 minutes.");
  }

  // CLOCK_UNCHECKED: device clock never verified against trusted source.
  if (!clockChecked) {
    add("CLOCK_UNCHECKED", "Device clock has not been verified against a trusted time source.");
  }

  // DEVICE_REBOOTED: boot count changed since previous event.
  if (previousEvent && event.bootCount !== previousEvent.bootCount) {
    add(
      "DEVICE_REBOOTED",
      `Device rebooted (boot count ${previousEvent.bootCount} → ${event.bootCount}).`,
    );
  }

  // OUTSIDE_SHIFT: check-in time falls outside the site's shift window.
  if (site) {
    const outside = isOutsideShift(deviceTimeMs, site.shiftStart, site.shiftEnd);
    if (outside === true) {
      add("OUTSIDE_SHIFT", `Check-in outside shift window (${site.shiftStart}–${site.shiftEnd}).`);
    }
  }

  // GUARD_NOT_CONFIRMED: guard not confirmed on post.
  if (!guardConfirmed) {
    add("GUARD_NOT_CONFIRMED", "Guard has not been confirmed on post.");
  }

  // ----- Inspection & V2 Operational Fraud Rules -----

  if (event.inspection) {
    const { inspection } = event;
    if (inspection.guardStatus === 'SLEEPING_ON_POST') {
      add("GUARD_SLEEPING", "Guard was found sleeping on post.");
    }
    if (inspection.guardStatus === 'ABSENT_POST') {
      add("GUARD_ABSENT", "Guard was absent from post.");
    }
    if (inspection.guardStatus === 'IMPROPER_UNIFORM' || inspection.uniformAndNameTagOk === false) {
      add("IMPROPER_UNIFORM", "Guard had improper uniform or missing name tag.");
    }

    if (site?.postType === 'ARMED') {
      if (inspection.weaponSerialMatched === false) {
        add("WEAPON_SERIAL_MISMATCH", `Weapon serial mismatch (Expected: ${site.assignedWeaponSerial}).`);
      }
      if (typeof inspection.countedRounds === 'number' && typeof site.assignedRounds === 'number') {
        if (inspection.countedRounds !== site.assignedRounds) {
          add("AMMO_DISCREPANCY", `Ammo discrepancy: counted ${inspection.countedRounds} vs expected ${site.assignedRounds}.`);
        }
      }
    }

    if (inspection.weaponCondition === 'UNATTENDED') {
      add("WEAPON_UNATTENDED", "Weapon was found unattended.");
    }
  }

  // UNMANNED_POST_ALERT: active site has no deployment/handover scan 30 minutes past shift start
  if (site && site.active) {
    const shiftStartMins = hhmmToMinutes(site.shiftStart);
    if (shiftStartMins !== null) {
      const nowMins = kampalaMinutesOfDay(deviceTimeMs);
      // Check if we are within the first 30-60 mins of the shift
      let diff = nowMins - shiftStartMins;
      if (diff < 0) diff += 24 * 60; // handle wrap around

      if (diff >= 30 && diff < 90) { // arbitrary window to avoid flagging all night
         // In a real system, we'd check if a HANDOVER/SCAN exists in this shift's start window
         // For evaluateFraud (per-event), we check if this event itself is the first one and it's late.
         const hasShiftStartEvent = previousEvents.some(e => {
            if (e.siteId !== site.id) return false;
            const et = toMs(e.deviceTimestampUtc) ?? 0;
            const em = kampalaMinutesOfDay(et);
            let ediff = em - shiftStartMins;
            if (ediff < 0) ediff += 24 * 60;
            return ediff >= 0 && ediff < 30;
         });
         if (!hasShiftStartEvent && diff >= 30) {
            // If this event is after 30 mins and no earlier event in shift start window
            // and this event isn't a handover/scan that happened earlier.
            // Simplified for V2 demo: flag if this check-in is the first one and it's 30+ mins late.
            add("UNMANNED_POST_ALERT", `No deployment or handover recorded within 30 minutes of shift start (${site.shiftStart}).`);
         }
      }
    }
  }

  const blocking = flags.some((f) => BLOCKING_FLAGS.includes(f));
  return { flags, blocking, reasons };
}

/**
 * Wave A strict VERIFIED gate.
 *
 * A PatrolEvent may only be marked VERIFIED when ALL THREE are true:
 *   (a) scanned via camera QR (source === 'QR', never manual site selection),
 *   (b) live GPS fix inside site.geofenceRadiusMeters with isMock !== true,
 *   (c) valid Guard 4-digit PIN verified against pinSalt/pinHash.
 *
 * Any manual site pick, missing GPS, mock GPS, missing/wrong Guard PIN, or
 * outside-geofence fix saves as UNVERIFIED with explicit flags
 * (MANUAL_LOCATION, GPS_MISSING, MOCK_LOCATION, OUTSIDE_GEOFENCE, INVALID_PIN)
 * and requires supervisor approval before publishing to clients.
 *
 * Note: the CheckInSource enum in this app uses "QR" / "MANUAL_SITE" /
 * "MANUAL_CODE"; the VERIFIED rule treats only "QR" as the camera QR scan.
 */
export function evaluateStrictVerified(inputs: {
  source: string;
  lat: number | null;
  lng: number | null;
  gpsTimestampUtc: string | null;
  distanceFromSiteMeters: number | null;
  site: Site | null;
  isMockLocation: boolean;
  pinOk: boolean;
}): {
  verificationStatus: "VERIFIED" | "UNVERIFIED";
  disqualifyingFlags: FraudFlag[];
  requiresApproval: boolean;
} {
  const { source, lat, lng, gpsTimestampUtc, distanceFromSiteMeters, site, isMockLocation, pinOk } = inputs;
  const flags: FraudFlag[] = [];

  const add = (flag: FraudFlag) => {
    if (!flags.includes(flag)) flags.push(flag);
  };

  // (a) source must be camera QR scan; any manual pick disqualifies VERIFIED.
  if (source !== "QR") {
    add("MANUAL_LOCATION");
  }

  // (b) live GPS fix inside geofence, not mock.
  const hasGpsFix = lat != null && lng != null && gpsTimestampUtc != null;
  if (!hasGpsFix) {
    add("GPS_MISSING");
  } else if (isMockLocation) {
    add("MOCK_LOCATION");
  } else if (
    site &&
    site.lat != null &&
    site.lng != null &&
    distanceFromSiteMeters != null &&
    distanceFromSiteMeters > (site.geofenceRadiusMeters ?? 0)
  ) {
    add("OUTSIDE_GEOFENCE");
  }

  // (c) valid Guard PIN verified against pinSalt/pinHash.
  if (!pinOk) {
    add("INVALID_PIN");
  }

  const requiresApproval = flags.length > 0;
  return {
    verificationStatus: flags.length === 0 ? "VERIFIED" : "UNVERIFIED",
    disqualifyingFlags: flags,
    requiresApproval,
  };
}
