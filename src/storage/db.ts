/**
 * Dexie database definition for AskariPulse (local-only, offline-first).
 */

import Dexie, { type Table } from "dexie";
import type { AppMetaRecord, CheckInLog, Guard, Site, RosterAssignment, StructuredIncident, ArmouryLog, Region, Zone, ClientContract, ClientInvoice, PublishedClientEvent, ClientNotification, CompanySubscription, VisitorLog, PayStatement, LeaveRequest, ClientTicket, ExtraGuardRequest, GuardCommendation, OccurrenceBookEntry, FacilityCheck, RapidResponseDispatch, K9Unit } from "../types/domain";

const DB_NAME = "askaripulse";

class AskariPulseDb extends Dexie {
  sites!: Table<Site, string>;
  guards!: Table<Guard, string>;
  logs!: Table<CheckInLog, string>;
  rosterAssignments!: Table<RosterAssignment, string>;
  incidents!: Table<StructuredIncident, string>;
  armouryLogs!: Table<ArmouryLog, string>;
  visitorLogs!: Table<VisitorLog, string>;
  regions!: Table<Region, string>;
  zones!: Table<Zone, string>;
  meta!: Table<AppMetaRecord, string>;
  clientContracts!: Table<ClientContract, string>;
  clientInvoices!: Table<ClientInvoice, string>;
  publishedClientEvents!: Table<PublishedClientEvent, string>;
  clientNotifications!: Table<ClientNotification, string>;
  companySubscriptions!: Table<CompanySubscription, string>;
  payStatements!: Table<PayStatement, string>;
  leaveRequests!: Table<LeaveRequest, string>;
  clientTickets!: Table<ClientTicket, string>;
  extraGuardRequests!: Table<ExtraGuardRequest, string>;
  guardCommendations!: Table<GuardCommendation, string>;
  occurrenceBookEntries!: Table<OccurrenceBookEntry, string>;
  facilityChecks!: Table<FacilityCheck, string>;
  rapidResponseDispatches!: Table<RapidResponseDispatch, string>;
  k9Units!: Table<K9Unit, string>;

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
    this.version(5).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode",
      guards: "id, active, badgeForceId, role, policeVettingStatus",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      meta: "key",
    });
    this.version(6).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      meta: "key",
    });
    this.version(7).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      meta: "key",
    });
    this.version(9).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      publishedClientEvents: "id, clientId, siteId",
      clientNotifications: "id, clientId, status",
      companySubscriptions: "id, companyId",
      visitorLogs: "id, siteId, visitType, timeInUtc",
      meta: "key",
    });
    this.version(11).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      publishedClientEvents: "id, clientId, siteId",
      clientNotifications: "id, clientId, status",
      companySubscriptions: "id, companyId",
      visitorLogs: "id, siteId, visitType, timeInUtc",
      payStatements: "id, guardId, monthLabel",
      leaveRequests: "id, guardId, status, startDate",
      clientTickets: "id, companyId, clientId, status",
      extraGuardRequests: "id, clientId, siteId, status",
      guardCommendations: "id, clientId, guardId",
      meta: "key",
    });
    this.version(12).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      publishedClientEvents: "id, clientId, siteId",
      clientNotifications: "id, clientId, status",
      companySubscriptions: "id, companyId",
      visitorLogs: "id, siteId, visitType, timeInUtc",
      payStatements: "id, guardId, monthLabel",
      leaveRequests: "id, guardId, status, startDate",
      clientTickets: "id, companyId, clientId, status",
      extraGuardRequests: "id, clientId, siteId, status",
      guardCommendations: "id, clientId, guardId",
      occurrenceBookEntries: "id, siteId, obNumber, entryType, occurredAtUtc",
      meta: "key",
    });
    this.version(13).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      publishedClientEvents: "id, clientId, siteId",
      clientNotifications: "id, clientId, status",
      companySubscriptions: "id, companyId",
      visitorLogs: "id, siteId, visitType, timeInUtc",
      payStatements: "id, guardId, monthLabel",
      leaveRequests: "id, guardId, status, startDate",
      clientTickets: "id, companyId, clientId, status",
      extraGuardRequests: "id, clientId, siteId, status",
      guardCommendations: "id, clientId, guardId",
      occurrenceBookEntries: "id, siteId, obNumber, entryType, occurredAtUtc",
      facilityChecks: "id, siteId, clientId, publishedToClient, checkedAtUtc",
      meta: "key",
    });
    this.version(14).stores({
      sites: "id, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId",
      guards: "id, active, badgeForceId, role, policeVettingStatus, regionId, zoneId",
      logs: "id, siteId, guardId, timestampUtc, status, sequenceNumber",
      rosterAssignments: "id, siteId, shiftDate, shiftType, assignedGuardId, status",
      incidents: "incidentId, siteId, occurredAtUtc, category",
      armouryLogs: "id, siteId, guardId, status, issuedAtUtc, returnedAtUtc",
      regions: "id, companyId, name",
      zones: "id, companyId, regionId, name",
      clientContracts: "id, clientId, siteId, active",
      clientInvoices: "id, clientId, status, dueDate",
      publishedClientEvents: "id, clientId, siteId",
      clientNotifications: "id, clientId, status",
      companySubscriptions: "id, companyId",
      visitorLogs: "id, siteId, visitType, timeInUtc",
      payStatements: "id, guardId, monthLabel",
      leaveRequests: "id, guardId, status, startDate",
      clientTickets: "id, companyId, clientId, status",
      extraGuardRequests: "id, clientId, siteId, status",
      guardCommendations: "id, clientId, guardId",
      occurrenceBookEntries: "id, siteId, obNumber, entryType, occurredAtUtc",
      facilityChecks: "id, siteId, clientId, publishedToClient, checkedAtUtc",
      rapidResponseDispatches: "id, companyId, siteId, clientId, status, alarmReceivedUtc, publishedToClient",
      k9Units: "id, companyId, dogCode, assignedHandlerId, assignedSiteId, vetClearanceStatus, isActive",
      meta: "key",
    });
    this.version(15).stores({ sites: "id, clientId, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId" });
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

/**
 * Counts local records across all operational tables (and audit logs)
 * that have not yet been synced to the server (syncedAtUtc is null/empty).
 */
export async function countUnsentLocalRecords(): Promise<number> {
  const db = await initDatabase();
  const tables = [
    db.logs,
    db.incidents,
    db.sites,
    db.guards,
    db.rosterAssignments,
    db.armouryLogs,
    db.payStatements,
    db.leaveRequests,
    db.occurrenceBookEntries,
    db.facilityChecks,
    db.rapidResponseDispatches,
    db.k9Units,
    db.visitorLogs,
    db.clientTickets,
    db.guardCommendations,
    db.extraGuardRequests,
    db.publishedClientEvents,
    db.clientNotifications,
  ];
  const isUnsent = (row: unknown): boolean => {
    const synced = (row as { syncedAtUtc?: string | null })?.syncedAtUtc;
    return synced == null || synced === "";
  };
  let total = 0;
  for (const table of tables) {
    const rows = await table.toArray();
    total += rows.filter(isUnsent).length;
  }
  const welfareMetaRows = await db.meta.filter((r) => r.key.startsWith("welfare-out:")).toArray();
  for (const row of welfareMetaRows) {
    try {
      const parsed = JSON.parse(row.value) as { syncedAtUtc?: string | null; syncStatus?: string };
      const unsent =
        typeof parsed.syncStatus === "string"
          ? parsed.syncStatus !== "sent"
          : parsed.syncedAtUtc == null || parsed.syncedAtUtc === "";
      if (unsent) total += 1;
    } catch {
      // Ignore malformed welfare queue row.
    }
  }
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem("askaripulse:auditEvents");
      if (raw) {
        const auditRows = JSON.parse(raw) as unknown[];
        if (Array.isArray(auditRows)) {
          total += auditRows.filter(isUnsent).length;
        }
      }
    } catch {
      // Ignore malformed audit cache.
    }
  }
  return total;
}

/**
 * Wipes all local company records in IndexedDB (used on sign-out,
 * revocation, or switching companies).
 */
export async function wipeLocalCompanyData(): Promise<void> {
  const db = await initDatabase();
  await Promise.all(db.tables.map((t) => t.clear()));
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("askaripulse:auditEvents");
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("zamu_audit_")) keysToRemove.push(k);
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  }
}
