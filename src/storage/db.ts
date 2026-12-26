/**
 * Dexie database definition for AskariPulse (local-only, offline-first).
 */

import Dexie, { type Table } from "dexie";
import type { AppMetaRecord, CheckInLog, Guard, Site, RosterAssignment, StructuredIncident, ArmouryLog } from "../types/domain";

const DB_NAME = "askaripulse";
const DB_VERSION = 5;

class AskariPulseDb extends Dexie {
  sites!: Table<Site, string>;
  guards!: Table<Guard, string>;
  logs!: Table<CheckInLog, string>;
  rosterAssignments!: Table<RosterAssignment, string>;
  incidents!: Table<StructuredIncident, string>;
  armouryLogs!: Table<ArmouryLog, string>;
  meta!: Table<AppMetaRecord, string>;

  constructor() {
    super(DB_NAME);

    this.version(1).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes",
      guards: "id, active, badgeForceId, role",
      logs: "id, siteId, guardId, timestampUtc, status",
      meta: "key",
    });
    this.version(2).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode",
      guards: "id, active, badgeForceId, role",
      logs: "id, siteId, guardId, timestampUtc, status",
      meta: "key",
    });
    this.version(3).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode",
      guards: "id, active, badgeForceId, role",
      logs: "id, siteId, guardId, timestampUtc, status",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      meta: "key",
    });
    this.version(DB_VERSION).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode",
      guards: "id, active, badgeForceId, role, policeVettingStatus",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      meta: "key",
    });
  }
}

let dbInstance: AskariPulseDb | null = null;

export async function initDatabase(): Promise<AskariPulseDb> {
  if (!dbInstance) {
    dbInstance = new AskariPulseDb();
    await dbInstance.open();
  }
  return dbInstance;
}

export const getDatabase = initDatabase;

export async function closeDatabase(): Promise<void> {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
