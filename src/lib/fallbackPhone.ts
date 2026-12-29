/**
 * V4.9.2 Kabiriti Missed-Call / SMS Fallback Arrival helper.
 *
 * Allows Control Room / Duty Officers to log an unverified arrival for guards
 * on walk-in posts without smartphones. Creates a PatrolEvent/CheckInLog with:
 *   - source: 'FALLBACK_PHONE'
 *   - verificationStatus: 'UNVERIFIED'
 *   - fraudFlags: ['FALLBACK_PHONE_CALL']
 * and automatically appends a Digital Occurrence Book (OB) entry so the Empty
 * Post alarm clears cleanly until the supervisor's physical QR + PIN round.
 */

import { createCheckIn } from "../storage/dataService";
import { createObEntry } from "../storage/repositories/occurrenceBook";
import { nowIso } from "./id";
import type { CheckInInput, CheckInLog, OccurrenceBookEntry } from "../types/domain";

export interface FallbackPhoneArrivalParams {
  siteId: string;
  siteName: string;
  guardId: string;
  guardName?: string;
  loggedById: string;
  loggedByName: string;
  callerPhone?: string;
  notes?: string;
  timestampUtc?: string;
}

/**
 * Pure builder for a FALLBACK_PHONE check-in payload.
 */
export function buildFallbackPhoneCheckInInput(
  params: Pick<FallbackPhoneArrivalParams, "siteId" | "guardId" | "callerPhone" | "notes" | "timestampUtc">,
): CheckInInput {
  const ts = params.timestampUtc ?? nowIso();
  const phoneNote = params.callerPhone?.trim() ? ` from ${params.callerPhone.trim()}` : "";
  const extraNote = params.notes?.trim() ? ` — ${params.notes.trim()}` : "";

  return {
    siteId: params.siteId,
    guardId: params.guardId,
    timestampUtc: ts,
    status: "ALL_CLEAR",
    locationMethod: "MANUAL",
    manualLocation: {
      label: "Kabiriti Flash / SMS Arrival",
      note: `Logged via missed call / SMS${phoneNote}`,
    },
    source: "FALLBACK_PHONE",
    verificationStatus: "UNVERIFIED",
    fraudFlags: ["FALLBACK_PHONE_CALL"],
    notes: `Kabiriti Flash / SMS arrival${phoneNote}${extraNote}. Awaiting supervisor QR + PIN verification.`,
  };
}

/**
 * Persists a FALLBACK_PHONE check-in log and an automatic Digital Occurrence Book entry.
 */
export async function logFallbackPhoneArrival(
  params: FallbackPhoneArrivalParams,
): Promise<{ checkIn: CheckInLog; obEntry: OccurrenceBookEntry }> {
  const input = buildFallbackPhoneCheckInInput(params);
  const checkIn = await createCheckIn(input);

  const phonePart = params.callerPhone?.trim() ? ` (${params.callerPhone.trim()})` : "";
  const guardPart = params.guardName?.trim() || params.guardId;
  const obEntry = await createObEntry({
    siteId: params.siteId,
    entryType: "CHECK_IN",
    recordedById: params.loggedById,
    recordedByName: params.loggedByName,
    summary: `Kabiriti Flash / SMS Arrival logged for ${guardPart} at ${params.siteName}${phonePart}. Unverified fallback — awaiting supervisor QR + PIN round.`,
    occurredAtUtc: input.timestampUtc,
  });

  return { checkIn, obEntry };
}
