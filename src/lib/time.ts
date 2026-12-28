/**
 * Explicit Africa/Kampala (EAT, UTC+3) date helpers (M4).
 *
 * Prevents 00:00–02:59 EAT from reading yesterday's UTC date when calling
 * `new Date().toISOString().slice(0, 10)`.
 */

export const KAMPALA_TIME_ZONE = "Africa/Kampala";

const kampalaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: KAMPALA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const kampalaHourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: KAMPALA_TIME_ZONE,
  hour: "2-digit",
  hour12: false,
});

/** Formats a Date as YYYY-MM-DD in Africa/Kampala (EAT, UTC+3). */
export function formatKampalaDate(date: Date = new Date()): string {
  const parts = kampalaDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/** Returns the 0-23 hour in Africa/Kampala (EAT, UTC+3). */
export function getKampalaHour(date: Date = new Date()): number {
  const raw = kampalaHourFormatter.format(date);
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return date.getUTCHours();
  return parsed === 24 ? 0 : parsed;
}

/** Adds (or subtracts) whole calendar days on a YYYY-MM-DD string without timezone drift. */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + days);
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
