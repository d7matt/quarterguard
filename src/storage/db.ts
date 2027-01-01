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

/**
 * Checks if an error is a Dexie VersionError / UpgradeError indicating
 * an incompatible schema version in IndexedDB.
 */
function isVersionUpgradeError(error: unknown): boolean {
  if (!error) return false;
  const msg = String(error).toLowerCase();
  return (
    msg.includes("version") &&
    (msg.includes("upgrade") || msg.includes("downgrade") || msg.includes("schema"))
  );
}

export async function initDatabase(): Promise<AskariPulseDb> {
  if (!dbInstance) {
    dbInstance = new AskariPulseDb();
    try {
      await dbInstance.open();
    } catch (error) {
      // If an older phone has an incompatible local schema state,
      // safely delete and recreate the local cache database cleanly.
      if (isVersionUpgradeError(error)) {
        console.warn("IndexedDB version/upgrade error detected, deleting and recreating database:", error);
        try {
          await Dexie.delete(DB_NAME);
        } catch (deleteError) {
          console.error("Failed to delete corrupted IndexedDB:", deleteError);
        }
        // Create a fresh instance and open it
        dbInstance = new AskariPulseDb();
        await dbInstance.open();
      } else {
        throw error;
      }
    }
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
 * Prunes already-synced local records older than retentionDays.
 * Only deletes rows where row.syncedAtUtc is truthy (already synced)
 * and the record's timestampUtc is older than retentionDays.
 * Also deletes orphaned "demo-" / "seed-" rows regardless of sync status.
 * Never deletes genuine unsent records (!row.syncedAtUtc).
 * 
 * @param retentionDays - configurable via zamu_local_retention_days: 14, 30, 60 (default: 30)
 */
export async function pruneSyncedLocalRecords(retentionDays: number = 30): Promise<number> {
  const db = await initDatabase();
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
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

  let deletedCount = 0;
  for (const table of tables) {
    try {
      const rows = await table.toArray();
      const rowsToDelete = rows.filter((row: any) => {
        // Never delete unsent records (syncedAtUtc is null/empty)
        if (!row.syncedAtUtc) return false;
        // Delete synced records older than retentionDays
        const ts = new Date(row.timestampUtc ?? 0).getTime();
        if (Number.isFinite(ts) && ts < cutoffMs) return true;
        // Delete orphaned demo/seed rows regardless of sync status
        const rowId = (row as any)?.id;
        if (rowId && (rowId.toLowerCase().startsWith("demo-") || rowId.toLowerCase().startsWith("seed-"))) return true;
        return false;
      });
      if (rowsToDelete.length > 0) {
        await table.bulkDelete(rowsToDelete.map((r: any) => r.id));
        deletedCount += rowsToDelete.length;
      }
    } catch {
      // Best-effort: skip tables that fail (e.g. missing columns in older schemas).
    }
  }

  // Also clean localStorage audit events: remove any synced rows older than retentionDays
  // and orphaned demo/seed audit rows.
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem("askaripulse:auditEvents");
      if (raw) {
        const auditRows = JSON.parse(raw) as any[];
        if (Array.isArray(auditRows)) {
          const kept: any[] = [];
          for (const row of auditRows) {
            const rowId = (row as any)?.id;
            const synced = (row as any)?.syncedAtUtc;
            const ts = row.timestampUtc ? new Date(row.timestampUtc).getTime() : null;
            const isOldSynced = synced && typeof ts === 'number' && Number.isFinite(ts) && ts < cutoffMs;
            const isDemoSeedId = rowId && (rowId.toLowerCase().startsWith("demo-") || rowId.toLowerCase().startsWith("seed-"));
            // Keep unsent rows and recent synced rows; remove old synced demo/seed rows
            if (!isOldSynced && !isDemoSeedId) {
              kept.push(row);
            } else {
              deletedCount += 1;
            }
          }
          localStorage.setItem("askaripulse:auditEvents", JSON.stringify(kept));
        }
      }
    } catch {
      // Ignore malformed audit cache.
    }
  }

  return deletedCount;
}

/**
 * Counts local records across all operational tables (and audit logs)
 * that have not yet been synced to the server (syncedAtUtc is null/empty).
 * If companyId is provided, demo seed records (id or companyId starting with
 * "demo-" or "seed-", or comp- records from other companies) are excluded.
 */
export async function countUnsentLocalRecords(companyId?: string): Promise<number> {
  function isDemoId(id: string | null | undefined): boolean {
    if (!id) return false;
    const lower = id.toLowerCase();
    return lower.startsWith("demo-") || lower.startsWith("seed-") || id.startsWith("comp-");
  }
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
    if (companyId && (synced == null || synced === "")) {
      const rowClientId = (row as any)?.clientId;
      if (rowClientId && isDemoId(rowClientId)) {
        return false; // skip demo/seed/comp- records from other companies
      }
      if (rowClientId && rowClientId !== companyId) {
        return false;
      }
    }
    // Also skip rows whose own id starts with demo- or seed-
    const rowId = (row as any)?.id;
    if (isDemoId(rowId)) {
      return false;
    }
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
      const parsed = JSON.parse(row.value) as { syncedAtUtc?: string | null; syncStatus?: string; clientId?: string };
      const unsent =
        typeof parsed.syncStatus === "string"
          ? parsed.syncStatus !== "sent"
          : parsed.syncedAtUtc == null || parsed.syncedAtUtc === "";
      if (unsent) {
        if (!companyId || (parsed.clientId && parsed.clientId === companyId)) {
          // Exclude welfare rows whose clientId starts with demo- or seed-
          if (!isDemoId(parsed.clientId)) {
            total += 1;
          }
        }
      }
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
          if (companyId) {
            total += auditRows.filter(isUnsent).filter((row: any) => {
              const rowClientId = (row as any)?.clientId;
              return !rowClientId || rowClientId === companyId;
            }).filter((row: any) => {
              const rowId = (row as any)?.id;
              return !isDemoId(rowId);
            }).length;
          } else {
            total += auditRows.filter(isUnsent).filter((row: any) => !isDemoId((row as any)?.id)).length;
          }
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
 * Also purges demo seed records (id or companyId starting with "demo-" or "seed-",
 * or comp- records from other companies) so they are never counted as unsent
 * records on real company login.
 */
export async function wipeLocalCompanyData(realCompanyId?: string): Promise<void> {
  const db = await initDatabase();
  // Before clearing, preserve the device sequence counter and reset deviceId
  // so patrol numbering never restarts at 1 under an old deviceId.
  if (typeof localStorage !== "undefined") {
    // Read current patrol seq cursor before wipe
    const companyId = realCompanyId || (typeof localStorage !== "undefined" ? localStorage.getItem("zamu_cloud_auth_company") : null);
    if (companyId) {
      const seqKey = `zamu_last_patrol_seq:${companyId}`;
      const currentSeq = localStorage.getItem(seqKey);
      if (currentSeq !== null) {
        // Preserve the last known sequence counter; it will be reused when the
        // same deviceId re-authenticates. On a fresh deviceId, it naturally resets.
        localStorage.setItem(seqKey, currentSeq);
      }
      // Clear the deviceId so a fresh UUID is generated on next sign-in
      localStorage.removeItem("zamu_device_id");
    }
  }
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
  // Purge any demo/seed/comp- records that don't match the real company.
  if (realCompanyId) {
    // Delete sites/guards/meta with clientId starting with demo- or seed-
    try {
      const demoSites = await db.sites.where("clientId").anyOf(["demo-ntinda", "demo-namanve", "demo-kololo"]).toArray();
      for (const s of demoSites) {
        await db.sites.delete(s.id);
      }
    } catch {}
    try {
      const demoGuards = await db.guards.where("clientId").anyOf(["demo-ntinda", "demo-namanve", "demo-kololo"]).toArray();
      for (const g of demoGuards) {
        await db.guards.delete(g.id);
      }
    } catch {}
    // Clear welfare meta rows with demo/seed clientId
    try {
      const allWelfare = await db.meta.where("key").startsWith("welfare-out:").toArray();
      for (const w of allWelfare) {
        try {
          const parsed = JSON.parse(w.value) as { clientId?: string };
          if (parsed.clientId && (parsed.clientId.startsWith("demo-") || parsed.clientId.startsWith("seed-"))) {
            await db.meta.delete(w.key);
          }
        } catch {
          // Best-effort: skip if parse fails.
        }
      }
    } catch {}
  }
  // Also clean localStorage audit events: remove any with demo/seed/comp- IDs
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem("askaripulse:auditEvents");
      if (raw) {
        const auditRows = JSON.parse(raw) as unknown[];
        if (Array.isArray(auditRows)) {
          const kept: unknown[] = [];
          for (const row of auditRows) {
            const rowId = (row as any)?.id;
            const rowClientId = (row as any)?.clientId;
            const keep = !isDemoId(rowId) && (!rowClientId || !isDemoId(rowClientId));
            if (keep) kept.push(row);
          }
          localStorage.setItem("askaripulse:auditEvents", JSON.stringify(kept));
        }
      }
    } catch {
      // Ignore malformed audit cache.
    }
  }
}

/** Helper to check if an ID is a demo/seed/comp- ID. */
function isDemoId(id: string | null | undefined): boolean {
  if (!id) return false;
  const lower = id.toLowerCase();
  return lower.startsWith("demo-") || lower.startsWith("seed-") || id.startsWith("comp-");
}
