/**
 * Night-shift compliance maths (SPEC.md section 6).
 * Night shift defaults to 20:00-06:00 Africa/Kampala.
 */

import type { CheckInLog, Site } from "../types/domain";

const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;
const NIGHT_START_HOUR = 20;
const NIGHT_END_HOUR = 6; // next day

export interface ShiftWindow {
  startUtc: Date;
  endUtc: Date;
}

/** Returns the night-shift window (20:00-06:00 Kampala) containing the given instant. */
export function nightShiftWindow(now: Date = new Date()): ShiftWindow {
  const shifted = new Date(now.getTime() + KAMPALA_OFFSET_MS);
  // Night start is 20:00 on the "shift day". If local hour < 6, we are in the
  // tail of the previous night's shift.
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();

  let startShifted: Date;
  if (hour >= NIGHT_START_HOUR) {
    startShifted = new Date(Date.UTC(year, month, day, NIGHT_START_HOUR, 0, 0));
  } else if (hour < NIGHT_END_HOUR) {
    startShifted = new Date(Date.UTC(year, month, day - 1, NIGHT_START_HOUR, 0, 0));
  } else {
    // Between 06:00 and 20:00: the "current" night shift hasn't started;
    // return the upcoming one so callers always get a valid window.
    startShifted = new Date(Date.UTC(year, month, day, NIGHT_START_HOUR, 0, 0));
  }

  const endShifted = new Date(startShifted.getTime() + 10 * 60 * 60 * 1000); // 10 hours
  return {
    startUtc: new Date(startShifted.getTime() - KAMPALA_OFFSET_MS),
    endUtc: new Date(endShifted.getTime() - KAMPALA_OFFSET_MS),
  };
}

export type SiteStatus = "OK" | "DUE_NOW" | "OVERDUE" | "NO_CHECK_IN";

export interface SiteCompliance {
  siteId: string;
  siteName: string;
  intervalMinutes: number;
  expected: number;
  logged: number;
  missed: number;
  percentage: number;
  lastCheckInUtc: string | null;
  status: SiteStatus;
  incidents: number;
  lateReliefs: number;
}

export interface ShiftCompliance {
  window: ShiftWindow;
  sites: SiteCompliance[];
  overallPercentage: number;
  totalExpected: number;
  totalLogged: number;
  totalMissed: number;
  totalIncidents: number;
  totalLateReliefs: number;
}

const GRACE_MINUTES = 15;

export function computeCompliance(
  sites: Site[],
  logs: CheckInLog[],
  now: Date = new Date(),
  window: ShiftWindow = nightShiftWindow(now),
): ShiftCompliance {
  const activeSites = sites.filter((s) => s.active);
  const windowStart = window.startUtc.getTime();
  const windowEnd = window.endUtc.getTime();

  const siteResults: SiteCompliance[] = activeSites.map((site) => {
    const siteLogs = logs.filter(
      (l) => l.siteId === site.id && new Date(l.timestampUtc).getTime() >= windowStart && new Date(l.timestampUtc).getTime() <= windowEnd,
    );

    const shiftDurationMinutes = (windowEnd - windowStart) / (60 * 1000);
    const expected = Math.ceil(shiftDurationMinutes / site.checkInIntervalMinutes);
    const logged = siteLogs.length;
    const missed = Math.max(0, expected - logged);
    const percentage = expected > 0 ? Math.round((logged / expected) * 100) : 100;

    const lastLog = siteLogs.reduce<CheckInLog | null>((acc, l) => {
      if (!acc) return l;
      return new Date(l.timestampUtc).getTime() > new Date(acc.timestampUtc).getTime() ? l : acc;
    }, null);

    let status: SiteStatus = "OK";
    if (siteLogs.length === 0) {
      status = "NO_CHECK_IN";
    } else if (lastLog) {
      const ageMinutes = (now.getTime() - new Date(lastLog.timestampUtc).getTime()) / (60 * 1000);
      if (ageMinutes > site.checkInIntervalMinutes + GRACE_MINUTES) {
        status = "OVERDUE";
      } else if (ageMinutes > site.checkInIntervalMinutes) {
        status = "DUE_NOW";
      }
    }

    const incidents = siteLogs.filter((l) => l.status === "INCIDENT").length;
    const lateReliefs = siteLogs.filter((l) => l.status === "RELIEF_LATE").length;

    return {
      siteId: site.id,
      siteName: site.name,
      intervalMinutes: site.checkInIntervalMinutes,
      expected,
      logged,
      missed,
      percentage,
      lastCheckInUtc: lastLog ? lastLog.timestampUtc : null,
      status,
      incidents,
      lateReliefs,
    };
  });

  const totalExpected = siteResults.reduce((a, s) => a + s.expected, 0);
  const totalLogged = siteResults.reduce((a, s) => a + s.logged, 0);
  const totalMissed = siteResults.reduce((a, s) => a + s.missed, 0);
  const totalIncidents = siteResults.reduce((a, s) => a + s.incidents, 0);
  const totalLateReliefs = siteResults.reduce((a, s) => a + s.lateReliefs, 0);
  const overallPercentage =
    siteResults.length > 0
      ? Math.round(siteResults.reduce((a, s) => a + s.percentage, 0) / siteResults.length)
      : 100;

  return {
    window,
    sites: siteResults,
    overallPercentage,
    totalExpected,
    totalLogged,
    totalMissed,
    totalIncidents,
    totalLateReliefs,
  };
}