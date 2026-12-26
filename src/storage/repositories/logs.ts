/**
 * Patrol check-in log repository. Logs are append-only: there is deliberately
 * no update/edit method. A corrected check-in is a new log entry.
 * Each event is hash-chained to the previous event, forming a persistent
 * sequenceNumber / eventHash chain rooted in the device's genesis hash.
 *
 * Wave A durable store-and-forward: each row also carries sync metadata
 * (syncedAtUtc, retryCount, lastSyncError) so unsynced events survive app
 * restarts, offline dead zones, and expired logins.
 */

import { createId, nowIso } from "../../lib/id";
import type { CheckInInput, CheckInLog } from "../../types/domain";
import { getDatabase } from "../db";
import { eventHashOf, genesisHash } from "../../lib/hash";
import { haversineMeters } from "../../lib/fraud";

export async function listLogs(): Promise<CheckInLog[]> {
  const db = await getDatabase();
  return db.logs.toArray();
}

export async function getLog(id: string): Promise<CheckInLog | undefined> {
  const db = await getDatabase();
  return db.logs.get(id);
}

export async function listLogsBySite(siteId: string): Promise<CheckInLog[]> {
  const db = await getDatabase();
  return db.logs.where("siteId").equals(siteId).toArray();
}

export async function listLogsByGuard(guardId: string): Promise<CheckInLog[]> {
  const db = await getDatabase();
  return db.logs.where("guardId").equals(guardId).toArray();
}

export async function countLogs(): Promise<number> {
  const db = await getDatabase();
  return db.logs.count();
}

export async function countUnsyncedLogs(): Promise<number> {
  const db = await getDatabase();
  const all = await db.logs.toArray();
  return all.filter((l) => l.syncedAtUtc == null).length;
}

export async function createCheckInLog(input: CheckInInput): Promise<CheckInLog> {
  const db = await getDatabase();

  // 1. Read the most recent event to determine the next sequence number and prevHash
  const allLogs = await db.logs.orderBy("sequenceNumber").reverse().toArray();
  const lastLog = allLogs[0];

  const newSequenceNumber = lastLog ? (lastLog.sequenceNumber ?? 0) + 1 : 1;
  const prevHash = lastLog ? lastLog.eventHash : await genesisHash(input.companyId ?? "comp-demo", input.guardId ?? "dev-1");

  // Resolve distance to site for the event hash (from the live GPS fix).
  const gpsLat = input.gps?.lat ?? null;
  const gpsLng = input.gps?.lng ?? null;
  let distanceFromSiteMeters: number | null = null;
  if (gpsLat != null && gpsLng != null && input.siteId) {
    const site = await db.sites.get(input.siteId);
    if (site) {
      distanceFromSiteMeters = haversineMeters(gpsLat, gpsLng, site.lat, site.lng);
    }
  }

  // 2. Compute the new event hash using all event fields (same order as hash.ts eventHashOf)
  const eventFields = [
    input.eventId ?? createId(),  // eventId
    input.kind ?? "SCAN",         // PatrolEventKind (default to SCAN for backward compat)
    input.voidsEventId ?? null,   // voidsEventId (null for non-VOID events)
    input.companyId ?? "comp-demo",
    input.deviceId ?? "dev-1",
    newSequenceNumber,
    prevHash,
    input.siteId ?? "",
    1,                             // siteRevision (default 1)
    input.guardId ?? "",
    input.timestampUtc,
    input.gps?.capturedAt ?? "",   // gpsTimestampUtc
    1000,                          // monotonicBootMs (placeholder)
    1,                             // bootCount (placeholder)
    gpsLat,                        // lat
    gpsLng,                        // lng
    input.gps?.accuracyMeters ?? 10, // accuracyMeters
    distanceFromSiteMeters,        // distanceFromSiteMeters
  ];

  const newEventHash = await eventHashOf(eventFields as (string | number | boolean | null)[]);

  const timestamp = nowIso();
  const log: CheckInLog = {
    ...input,
    id: input.eventId ?? createId(),
    createdAt: timestamp,
    schemaVersion: 1,
    sequenceNumber: newSequenceNumber,
    prevEventHash: prevHash,
    eventHash: newEventHash,
    verificationStatus: input.verificationStatus ?? "VERIFIED",
    fraudFlags: input.fraudFlags ?? [],
    // Sync metadata (durable store-and-forward): starts unsynced.
    syncedAtUtc: null,
    retryCount: 0,
    lastSyncError: null,
  };

  await db.logs.add(log);
  return log;
}

/** Internal cleanup helper for the smoke test and guarded reset. Not part of the UI flow. */
export async function removeLog(id: string): Promise<void> {
  const db = await getDatabase();
  await db.logs.delete(id);
}
