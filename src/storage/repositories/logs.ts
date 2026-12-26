/**
 * Patrol check-in log repository. Logs are append-only: there is deliberately
 * no update/edit method. A corrected check-in is a new log entry.
 * Each event is hash-chained to the previous event, forming a persistent
 * sequenceNumber / eventHash chain rooted in the device's genesis hash.
 */

import { createId, nowIso } from "../../lib/id";
import type { CheckInInput, CheckInLog } from "../../types/domain";
import { getDatabase } from "../db";
import { eventHashOf, genesisHash } from "../../lib/hash";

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

export async function createCheckInLog(input: CheckInInput): Promise<CheckInLog> {
  const db = await getDatabase();

  // 1. Read the most recent event to determine the next sequence number and prevHash
  const allLogs = await db.logs.orderBy("sequenceNumber").reverse().toArray();
  const lastLog = allLogs[0];

  const newSequenceNumber = lastLog ? (lastLog.sequenceNumber ?? 0) + 1 : 1;
  const prevHash = lastLog ? lastLog.eventHash : await genesisHash(input.companyId ?? "comp-demo", input.guardId ?? "dev-1");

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
    "",                            // gpsTimestampUtc (optional, empty if not provided)
    1000,                          // monotonicBootMs (placeholder)
    1,                             // bootCount (placeholder)
    input.gps?.lat ?? undefined,        // lat
    input.gps?.lng ?? undefined,        // lng
    input.gps?.accuracyMeters ?? 10,    // accuracyMeters
    undefined,                          // distanceFromSiteMeters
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
  };

  await db.logs.add(log);
  return log;
}

/** Internal cleanup helper for the smoke test and guarded reset. Not part of the UI flow. */
export async function removeLog(id: string): Promise<void> {
  const db = await getDatabase();
  await db.logs.delete(id);
}