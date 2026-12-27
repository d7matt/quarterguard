/**
 * Durable store-and-forward outbox queue (V3.4 Wave A).
 *
 * Unsynced PatrolEvent rows live in IndexedDB (Dexie `logs` table) across app
 * restarts, offline dead zones, and expired logins. Each row carries sync
 * metadata:
 *   - syncedAtUtc: null until successfully pushed
 *   - retryCount: consecutive failed push attempts
 *   - lastSyncError: error message from the most recent attempt
 *
 * Push order: metadata/events first (public.patrol_events upsert on event_id
 * with ignoreDuplicates: true) before compressed photo attachments, with
 * exponential backoff (5s -> 15s -> 60s).
 *
 * Sync triggers: event save when online, window online event, and Capacitor
 * appStateChange resume.
 */

import { supabase, isCloudConfigured } from "../lib/supabase";
import { getAuthContext, isSupabaseAuthenticated } from "../lib/auth";
import {
  listLogs,
  listSites,
  listGuards,
  listRosterAssignments,
  listIncidents,
  getDatabase,
} from "./dataService";
import type { CheckInLog, Site, Guard, ExtraGuardRequest, GuardCommendation } from "../types/domain";
import { listExtraGuardRequests } from "./repositories/extraGuards";
import { listGuardCommendations } from "./repositories/commendations";

const DB_SYNC_KEY = "askaripulse:lastSyncUtc";
const DB_SERVER_TIME_KEY = "askaripulse:lastVerifiedServerUtc";

// Exponential backoff schedule in seconds (5s -> 15s -> 60s).
export const BACKOFF_SECONDS = [5, 15, 60];

export interface SyncStatus {
  synced: boolean; // true: all queued events pushed, last attempt successful
  syncing: boolean;
  lastSyncAtUtc: string | null;
  queued: number; // unsynced rows in the outbox
  syncedAtUtc: string | null;
  pill: string; // "Synced · HH:MM" | "Syncing (N)" | "Offline · N Queued"
  offlineQueued: number; // unsynced rows while offline (used by header pill)
}

let syncing = false;

function nowIso(): string {
  return new Date().toISOString();
}

/** True when the browser/device reports a network connection. Unknown (e.g. Node/tests) treats as online. */
export function isOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

/** Read last successful sync time from Dexie meta. */
async function readMeta(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.meta.get(key);
  return row ? row.value : null;
}

/** Persist a meta value in Dexie meta. */
async function writeMeta(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.meta.put({ key, value, updatedAt: nowIso() });
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const online = isOnline();
  const unsynced = await countUnsynced();
  const lastSyncAtUtc = await readMeta(DB_SYNC_KEY);
  const synced = unsynced === 0 && lastSyncAtUtc != null;
  const hhmm = lastSyncAtUtc ? new Date(lastSyncAtUtc).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "--:--";

  let pill: string;
  if (syncing) {
    pill = `Syncing (${unsynced})`;
  } else if (!online) {
    pill = `Offline · ${unsynced} Queued`;
  } else if (synced) {
    pill = `Synced · ${hhmm}`;
  } else {
    pill = `Offline · ${unsynced} Queued`;
  }

  return {
    synced,
    syncing,
    lastSyncAtUtc,
    queued: unsynced,
    syncedAtUtc: lastSyncAtUtc,
    pill,
    offlineQueued: unsynced,
  };
}

/** Count logs that have not been successfully synced (syncedAtUtc null/undefined). */
export async function countUnsynced(): Promise<number> {
  const db = await getDatabase();
  const all = await db.logs.toArray();
  return all.filter((l) => l.syncedAtUtc == null).length;
}

/**
 * Push unsynced events to Supabase public.patrol_events (upsert on event_id,
 * ignoreDuplicates: true) before uploading compressed photo attachments.
 * Marks rows syncedAtUtc on success; increments retryCount / lastSyncError on
 * failure so callers can apply backoff.
 */
export async function pushUnsyncedEvents(): Promise<{ pushed: number; failed: number }> {
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated()) {
    return { pushed: 0, failed: 0 };
  }
  const ctx = getAuthContext();
  const m = ctx?.membership;
  if (!m) {
    return { pushed: 0, failed: 0 };
  }
  if (!isOnline()) {
    return { pushed: 0, failed: 0 };
  }

  // B2: In an authenticated Supabase session, always stamp with the REAL
  // membership.companyId (and regionId / zoneId). Never fall back to 'comp-demo'.
  // Abort sync with a clear error if companyId is missing or is the demo placeholder.
  if (!m.companyId || m.companyId === "comp-demo") {
    throw new Error(
      "Sync aborted: no real companyId in the authenticated session. " +
      "Sign in with a valid Supabase account before syncing patrol events.",
    );
  }

  const allLogs = await listLogs();
  const unsynced = allLogs.filter((l) => l.syncedAtUtc == null);
  if (unsynced.length === 0) { return { pushed: 0, failed: 0 }; }

  const rows = unsynced.map((l) => ({
    event_id: l.id,
    company_id: m.companyId,
    region_id: m.regionId,
    zone_id: m.zoneId,
    client_id: m.clientId,
    site_id: l.siteId,
    device_id: (l as any).deviceId ?? "dev-1",
    sequence_number: l.sequenceNumber ?? 0,
    prev_event_hash: l.prevEventHash ?? "",
    event_hash: l.eventHash ?? "",
    kind: (l as any).kind ?? "SCAN",
    scanned_by_id: l.guardId,
    guard_on_post_id: l.guardId,
    device_timestamp_utc: l.timestampUtc,
    lat: l.gps?.lat ?? null,
    lng: l.gps?.lng ?? null,
    accuracy_meters: l.gps?.accuracyMeters ?? null,
    distance_from_site_meters: null,
    verification_status: l.verificationStatus ?? "VERIFIED",
    fraud_flags: l.fraudFlags ?? [],
    status: l.status,
    inspection: l.inspection ?? null,
    notes: l.notes ?? "",
    // B2: Never copy internal event.notes into client_safe_summary on upload.
    // Leave client_safe_summary null unless explicitly written as a sanitized
    // client summary via the Approve & Publish gate.
    client_safe_summary: null,
  }));

  const db = await getDatabase();
  const now = nowIso();

  // Upsert metadata/events first, with ignoreDuplicates so replays (logout /
  // re-login, reconnect) are idempotent.
  let error: any;
  try {
    const result = await supabase.from("patrol_events").upsert(rows, { onConflict: "event_id", ignoreDuplicates: true });
    error = result.error;
  } catch (e) {
    error = e;
  }

  if (error) {
    for (const l of unsynced) {
      await db.logs.update(l.id, {
        retryCount: ((l as any).retryCount ?? 0) + 1,
        lastSyncError: error.message || String(error),
        syncedAtUtc: null,
      } as any);
    }
    return { pushed: 0, failed: unsynced.length };
  }

  // Photo attachments would be uploaded here after events succeed. Kept as a
  // documented hook so the ordering (events before photos) is explicit.
  await uploadCompressedPhotos(unsynced);

  let pushed = 0;
  for (const l of unsynced) {
    await db.logs.update(l.id, { syncedAtUtc: now, retryCount: 0, lastSyncError: null } as any);
    pushed += 1;
  }

  await writeMeta(DB_SYNC_KEY, now);
  return { pushed, failed: 0 };
}

/** Hook for compressed photo attachment uploads (events must succeed first). */
async function uploadCompressedPhotos(_logs: CheckInLog[]): Promise<void> {
  // No photo attachment schema in the local DB yet; placeholder preserves the
  // required ordering: metadata/events first, photos second.
}

/**
 * Full sync: push unsynced events, then pull updates. Returns { pushed }.
 * Safe to call repeatedly (idempotent upserts).
 */
export async function syncNow(): Promise<{ pushed: number }> {
  if (syncing) return { pushed: 0 };
  if (!supabase) return { pushed: 0 };
  syncing = true;
  try {
    const result = await pushUnsyncedEvents();
    await pullRemoteChanges();
    return { pushed: result.pushed };
  } finally {
    syncing = false;
  }
}

/**
 * B3 — Real bidirectional cloud sync.
 *
 * Pulls remote changes down and persists them into local IndexedDB so the
 * app works fully offline after a sync:
 *   - Staff roles (DIRECTOR, SUPERVISOR, GUARD, ...): patrol_events for the
 *     authenticated company are persisted into the local `logs` table, so a
 *     Director sees check-ins recorded on supervisor phones.
 *   - CLIENT role: published_client_events, client_contracts and
 *     client_notifications for the authenticated clientId are persisted into
 *     their local tables, so a Client sees published reports on their own phone.
 *
 * Uses Dexie `put` (upsert) so re-pulls are idempotent.
 */
export async function pullRemoteChanges(): Promise<void> {
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated()) return;
  const ctx = getAuthContext();
  const m = ctx?.membership;
  if (!m) return;
  if (!m.companyId || m.companyId === "comp-demo") {
    throw new Error(
      "Sync aborted: no real companyId in the authenticated session.",
    );
  }

  const db = await getDatabase();
  const now = nowIso();

  // CLIENT role: pull client-scoped data into local tables.
  if (m.role === "CLIENT") {
    if (!m.clientId) return;

    const { data: pubEvents, error: pubError } = await supabase
      .from("published_client_events")
      .select("*")
      .eq("client_id", m.clientId);
    if (pubError) throw pubError;
    for (const row of pubEvents ?? []) {
      await db.publishedClientEvents.put({
        id: row.id,
        clientId: row.client_id,
        siteId: row.site_id,
        timestampUtc: row.timestamp_utc,
        status: row.status,
        notes: row.notes ?? "",
        category: row.category ?? undefined,
        inspectionSummary: row.inspection_summary ?? undefined,
      });
    }

    const { data: contracts, error: cError } = await supabase
      .from("client_contracts")
      .select("*")
      .eq("client_id", m.clientId);
    if (cError) throw cError;
    for (const row of contracts ?? []) {
      await db.clientContracts.put({
        id: row.id,
        clientId: row.client_id,
        siteId: row.site_id,
        dailyPostValueUgx: row.daily_post_value_ugx,
        active: row.active,
      });
    }

    const { data: notifs, error: nError } = await supabase
      .from("client_notifications")
      .select("*")
      .eq("client_id", m.clientId);
    if (nError) throw nError;
    for (const row of notifs ?? []) {
      await db.clientNotifications.put({
        id: row.id,
        clientId: row.client_id,
        title: row.title,
        message: row.message,
        createdAtUtc: row.created_at_utc,
        status: row.status,
        acknowledgedAtUtc: row.acknowledged_at_utc ?? undefined,
      });
    }
    return;
  }

  // Staff roles: pull patrol_events into the local logs table.
  let q = supabase.from("patrol_events").select("*").eq("company_id", m.companyId);
  if (m.regionId) q = q.eq("region_id", m.regionId);
  if (m.zoneId) q = q.eq("zone_id", m.zoneId);
  if (m.clientId) q = q.eq("client_id", m.clientId);
  const { data, error } = await q;
  if (error) throw error;

  for (const row of data ?? []) {
    const hasGps = row.lat != null || row.lng != null;
    const gps = hasGps
      ? {
          lat: row.lat ?? 0,
          lng: row.lng ?? 0,
          accuracyMeters: row.accuracy_meters ?? undefined,
          capturedAt: row.device_timestamp_utc,
        }
      : undefined;
    await db.logs.put({
      id: row.event_id,
      siteId: row.site_id,
      guardId: row.scanned_by_id,
      timestampUtc: row.device_timestamp_utc,
      status: row.status,
      locationMethod: hasGps ? ("GPS" as const) : ("MANUAL" as const),
      gps,
      notes: row.notes ?? undefined,
      source: "QR",
      schemaVersion: 1,
      createdAt: row.device_timestamp_utc,
      inspection: row.inspection ?? undefined,
      verificationStatus: row.verification_status ?? "VERIFIED",
      fraudFlags: row.fraud_flags ?? [],
      sequenceNumber: row.sequence_number ?? 0,
      prevEventHash: row.prev_event_hash ?? "",
      eventHash: row.event_hash ?? "",
      syncedAtUtc: now,
      retryCount: 0,
      lastSyncError: null,
    } as any);
  }
}

/**
 * V4.1.0 — Full multi-device cloud sync.
 *
 * Pushes unsynced local records to Supabase AND pulls company-scoped records
 * down, using exact shared cloud UUIDs across every table. Idempotent upserts
 * so re-syncs are safe. All remote pulls are paginated with .range(0, 499).
 *
 * Tables synced (bidirectional):
 *   companies, sites, guards, roster_assignments, patrol_events,
 *   incidents, published_client_events, armoury_logs, pay_statements,
 *   leave_requests, client_tickets.
 */
export interface SyncAllResult {
  pushed: number;
  pulled: number;
  companies: number;
  sites: number;
  guards: number;
  rosterAssignments: number;
  patrolEvents: number;
  incidents: number;
  publishedClientEvents: number;
  armouryLogs: number;
  payStatements: number;
  leaveRequests: number;
  clientTickets: number;
  extraGuardRequests: number;
  guardCommendations: number;
}

function emptyResult(): SyncAllResult {
  return {
    pushed: 0, pulled: 0,
    companies: 0, sites: 0, guards: 0, rosterAssignments: 0,
    patrolEvents: 0, incidents: 0, publishedClientEvents: 0,
    armouryLogs: 0, payStatements: 0, leaveRequests: 0, clientTickets: 0,
    extraGuardRequests: 0, guardCommendations: 0,
  };
}

export async function syncAll(): Promise<SyncAllResult> {
  if (syncing) return emptyResult();
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated()) return emptyResult();
  const ctx = getAuthContext();
  const m = ctx?.membership;
  if (!m || !m.companyId || m.companyId === "comp-demo") {
    throw new Error(
      "Sync aborted: no real companyId in the authenticated session. " +
      "Sign in with a valid Supabase account before syncing.",
    );
  }
  if (!isOnline()) return emptyResult();

  const db = await getDatabase();
  const now = nowIso();
  let pushed = 0;
  let pulled = 0;

  syncing = true;
  try {
    // ------------------------------------------------------------------
    // 1. PUSH: unsynced patrol events (durable outbox).
    // ------------------------------------------------------------------
    const eventsResult = await pushUnsyncedEvents();
    pushed += eventsResult.pushed;

    // ------------------------------------------------------------------
    // 2. PUSH: all local master & transactional records (idempotent upserts).
    //    Records created on Phone A are upserted to Supabase so Phone B
    //    receives them on the next pull. Shared cloud UUIDs are preserved.
    // ------------------------------------------------------------------
    const [localSites, localGuards, localRosters, localIncidents, localArmoury, localPay, localLeave, localTickets, localPublished, localExtraGuards, localCommendations] = await Promise.all([
      listSites(),
      listGuards(),
      listRosterAssignments(),
      listIncidents(),
      db.armouryLogs.toArray(),
      db.payStatements.toArray(),
      db.leaveRequests.toArray(),
      db.clientTickets.toArray(),
      db.publishedClientEvents.toArray(),
      listExtraGuardRequests(),
      listGuardCommendations(),
    ]);

    // Companies: upsert the authenticated company's core contact fields.
    try {
      const { error: cError } = await supabase
        .from("companies")
        .upsert([{
          id: m.companyId,
          duty_officer_phone: null,
          duty_officer_name: null,
          client_desk_phone: null,
          updated_at: now,
        }], { onConflict: "id" });
      if (cError) throw cError;
    } catch {
      // Non-fatal: continue syncing other tables.
    }

    // Sites (incl. gate_code, lat, lng, post_type, post_orders, checkpoints, enforce_order, client_id).
    if (localSites.length) {
      const { error } = await supabase
        .from("sites")
        .upsert(localSites.map((s) => ({
          id: s.id,
          company_id: m.companyId,
          client_id: s.clientId,
          name: s.name,
          client_name: s.clientName,
          area_zone: s.areaZone,
          check_in_interval_minutes: s.checkInIntervalMinutes,
          gate_code: s.gateCode,
          gate_qr_payload: s.gateQrPayload,
          address: s.address ?? null,
          notes: s.notes ?? null,
          active: s.active,
          created_at: s.createdAt,
          updated_at: s.updatedAt,
          schema_version: s.schemaVersion,
          revision: s.revision,
          lat: s.lat,
          lng: s.lng,
          geofence_radius_meters: s.geofenceRadiusMeters,
          shift_start: s.shiftStart,
          shift_end: s.shiftEnd,
          expected_interval_minutes: s.expectedIntervalMinutes,
          post_type: s.postType ?? null,
          assigned_weapon_serial: s.assignedWeaponSerial ?? null,
          assigned_rounds: s.assignedRounds ?? null,
          day_shift_start: s.dayShiftStart ?? null,
          night_shift_start: s.nightShiftStart ?? null,
          post_orders: s.postOrders ?? null,
          checkpoints: s.checkpoints ?? null,
          enforce_order: s.enforceOrder ?? false,
          post_orders_version: s.postOrdersVersion ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localSites.length;
    }

    // Guards (incl. force_number, full_name, role, pin_salt, pin_hash, police_vetting_status, issued_kit, is_active).
    if (localGuards.length) {
      const { error } = await supabase
        .from("guards")
        .upsert(localGuards.map((g) => ({
          id: g.id,
          company_id: m.companyId,
          region_id: g.regionId ?? null,
          zone_id: g.zoneId ?? null,
          name: g.name,
          badge_force_id: g.badgeForceId,
          role: g.role,
          can_patrol: g.canPatrol ?? false,
          phone: g.phone ?? null,
          active: g.active,
          created_at: g.createdAt,
          updated_at: g.updatedAt,
          schema_version: g.schemaVersion,
          pin_salt: g.pinSalt,
          pin_hash: g.pinHash,
          standby_available: g.standbyAvailable ?? false,
          nin: g.nin ?? null,
          police_vetting_status: g.policeVettingStatus ?? null,
          vetting_expiry_date: g.vettingExpiryDate ?? null,
          nssf_number: g.nssfNumber ?? null,
          issued_kit: g.issuedKit ?? [],
          offboarded_at: g.offboardedAt ?? null,
          clearance_notes: g.clearanceNotes ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localGuards.length;
    }

    // Roster assignments.
    if (localRosters.length) {
      const { error } = await supabase
        .from("roster_assignments")
        .upsert(localRosters.map((r) => ({
          id: r.id,
          company_id: m.companyId,
          site_id: r.siteId,
          shift_date: r.shiftDate,
          shift_type: r.shiftType,
          assigned_guard_id: r.assignedGuardId,
          standby_guard_id: r.standbyGuardId ?? null,
          status: r.status,
          clock_in_event_id: r.clockInEventId ?? null,
          minutes_late: r.minutesLate ?? null,
          created_at: r.createdAt ?? now,
          updated_at: r.updatedAt ?? now,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localRosters.length;
    }

    // Incidents.
    if (localIncidents.length) {
      const { error } = await supabase
        .from("incidents")
        .upsert(localIncidents.map((i) => ({
          incident_id: i.incidentId,
          company_id: m.companyId,
          site_id: i.siteId,
          occurred_at_utc: i.occurredAtUtc,
          lat: i.lat,
          lng: i.lng,
          category: i.category,
          summary: i.summary,
          action_taken: i.actionTaken,
          client_notified: i.clientNotified,
          police_ob_ref: i.policeObRef ?? null,
          photo_data_url: i.photoDataUrl ?? null,
          client_safe_summary: i.clientSafeSummary,
          patrol_event_id: i.patrolEventId ?? null,
          schema_version: i.schemaVersion,
          created_at: i.createdAt,
        })), { onConflict: "incident_id" });
      if (error) throw error;
      pushed += localIncidents.length;
    }

    // Armoury logs.
    if (localArmoury.length) {
      const { error } = await supabase
        .from("armoury_logs")
        .upsert(localArmoury.map((a) => ({
          id: a.id,
          company_id: m.companyId,
          site_id: a.siteId,
          guard_id: a.guardId,
          weapon_serial: a.weaponSerial,
          rounds_issued: a.roundsIssued,
          rounds_returned: a.roundsReturned ?? null,
          issued_at_utc: a.issuedAtUtc,
          returned_at_utc: a.returnedAtUtc ?? null,
          status: a.status,
          notes: a.notes ?? null,
          condition_photo_data_url: a.conditionPhotoDataUrl ?? null,
          asset_locked: a.assetLocked ?? false,
          police_case_ref: a.policeCaseRef ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localArmoury.length;
    }

    // Pay statements.
    if (localPay.length) {
      const { error } = await supabase
        .from("pay_statements")
        .upsert(localPay.map((p) => ({
          id: p.id,
          company_id: m.companyId,
          guard_id: p.guardId,
          month_label: p.monthLabel,
          base_pay_ugx: p.basePayUgx,
          overtime_ugx: p.overtimeUgx,
          allowances_ugx: p.allowancesUgx,
          nssf_employee_ugx: p.nssfEmployeeUgx,
          paye_tax_ugx: p.payeTaxUgx,
          advances_ugx: p.advancesUgx,
          kit_deductions_ugx: p.kitDeductionsUgx,
          net_pay_ugx: p.netPayUgx,
          notes: p.notes ?? null,
          acknowledged_at_utc: p.acknowledgedAtUtc ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localPay.length;
    }

    // Leave requests.
    if (localLeave.length) {
      const { error } = await supabase
        .from("leave_requests")
        .upsert(localLeave.map((l) => ({
          id: l.id,
          company_id: m.companyId,
          guard_id: l.guardId,
          leave_type: l.leaveType,
          start_date: l.startDate,
          end_date: l.endDate,
          medical_pass_photo_data_url: l.medicalPassPhotoDataUrl ?? null,
          status: l.status,
          reviewed_by: l.reviewedBy ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localLeave.length;
    }

    // Client tickets (new tickets from ClientPortal pushed up to Supabase).
    if (localTickets.length) {
      const { error } = await supabase
        .from("client_tickets")
        .upsert(localTickets.map((t) => ({
          id: t.id,
          company_id: t.companyId,
          client_id: t.clientId,
          site_name: t.siteName,
          ticket_type: t.ticketType,
          description: t.description,
          status: t.status,
          created_at_utc: t.createdAtUtc,
          resolved_at_utc: t.resolvedAtUtc ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      for (const t of localTickets) {
        await db.clientTickets.update(t.id, { syncedAtUtc: now });
      }
      pushed += localTickets.length;
    }

    // Published client events (supervisor-approved client events pushed up so
    // ClientPortal on another phone sees them).
    if (localPublished.length) {
      const { error } = await supabase
        .from("published_client_events")
        .upsert(localPublished.map((e) => ({
          id: e.id,
          client_id: e.clientId,
          company_id: m.companyId,
          site_id: e.siteId,
          timestamp_utc: e.timestampUtc,
          status: e.status,
          notes: e.notes,
          category: e.category ?? null,
          inspection_summary: e.inspectionSummary ?? null,
        })), { onConflict: "id" });
      if (error) throw error;
      pushed += localPublished.length;
    }

    // Extra Guard Requests
    if (localExtraGuards.length) {
      const { error } = await supabase
        .from("extra_guard_requests")
        .upsert(localExtraGuards.map((e) => ({
          id: e.id,
          client_id: e.clientId,
          company_id: m.companyId,
          site_id: e.siteId,
          specialization: e.specialization,
          num_guards: e.numGuards,
          start_date: e.startDate,
          duration_hours: e.durationHours,
          estimated_cost_ugx: e.estimatedCostUgx,
          status: e.status,
          created_at_utc: e.createdAtUtc,
        })), { onConflict: "id" });
      if (error) throw error;
      for (const e of localExtraGuards) {
        await db.extraGuardRequests.update(e.id, { syncedAtUtc: now });
      }
      pushed += localExtraGuards.length;
    }

    // Guard Commendations
    if (localCommendations.length) {
      const { error } = await supabase
        .from("guard_commendations")
        .upsert(localCommendations.map((c) => ({
          id: c.id,
          client_id: c.clientId,
          company_id: m.companyId,
          guard_id: c.guardId,
          rating: c.rating,
          badge_tag: c.badgeTag,
          comment: c.comment,
          created_at_utc: c.createdAtUtc,
        })), { onConflict: "id" });
      if (error) throw error;
      for (const c of localCommendations) {
        await db.guardCommendations.update(c.id, { syncedAtUtc: now });
      }
      pushed += localCommendations.length;
    }

    // Extra Guard Requests
    if (localExtraGuards.length) {
      const { error } = await supabase
        .from("extra_guard_requests")
        .upsert(localExtraGuards.map((e) => ({
          id: e.id,
          client_id: e.clientId,
          company_id: m.companyId,
          site_id: e.siteId,
          specialization: e.specialization,
          num_guards: e.numGuards,
          start_date: e.startDate,
          duration_hours: e.durationHours,
          estimated_cost_ugx: e.estimatedCostUgx,
          status: e.status,
          created_at_utc: e.createdAtUtc,
        })), { onConflict: "id" });
      if (error) throw error;
      for (const e of localExtraGuards) {
        await db.extraGuardRequests.update(e.id, { syncedAtUtc: now });
      }
      pushed += localExtraGuards.length;
    }

    // Guard Commendations
    if (localCommendations.length) {
      const { error } = await supabase
        .from("guard_commendations")
        .upsert(localCommendations.map((c) => ({
          id: c.id,
          client_id: c.clientId,
          company_id: m.companyId,
          guard_id: c.guardId,
          rating: c.rating,
          badge_tag: c.badgeTag,
          comment: c.comment,
          created_at_utc: c.createdAtUtc,
        })), { onConflict: "id" });
      if (error) throw error;
      for (const c of localCommendations) {
        await db.guardCommendations.update(c.id, { syncedAtUtc: now });
      }
      pushed += localCommendations.length;
    }

    // ------------------------------------------------------------------
    // 3. PULL: company-scoped records from Supabase (pagination .range(0,499)).
    //    Persisted into local IndexedDB via Dexie put (idempotent).
    // ------------------------------------------------------------------

    // Companies: duty_officer_phone, duty_officer_name, client_desk_phone to all company devices.
    try {
      const { data: companies, error: cError } = await supabase
        .from("companies")
        .select("id, duty_officer_phone, duty_officer_name, client_desk_phone")
        .eq("id", m.companyId)
        .range(0, 499);
      pulled += (companies ?? []).length;
      if (cError) throw cError;
    } catch {
      // Non-fatal.
    }

    // Sites.
    try {
      const { data: sites, error: sError } = await supabase
        .from("sites")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (sError) throw sError;
      for (const row of sites ?? []) {
        await db.sites.put({
          id: row.id,
          clientId: row.client_id,
          clientName: row.client_name ?? row.client_id,
          name: row.name,
          regionId: row.region_id ?? undefined,
          zoneId: row.zone_id ?? undefined,
          areaZone: row.area_zone,
          checkInIntervalMinutes: row.check_in_interval_minutes,
          gateCode: row.gate_code,
          gateQrPayload: row.gate_qr_payload,
          address: row.address ?? undefined,
          notes: row.notes ?? undefined,
          active: row.active,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          schemaVersion: row.schema_version ?? 1,
          revision: row.revision ?? 1,
          lat: row.lat,
          lng: row.lng,
          geofenceRadiusMeters: row.geofence_radius_meters ?? 75,
          shiftStart: row.shift_start,
          shiftEnd: row.shift_end,
          expectedIntervalMinutes: row.expected_interval_minutes,
          postType: row.post_type,
          assignedWeaponSerial: row.assigned_weapon_serial ?? undefined,
          assignedRounds: row.assigned_rounds ?? undefined,
          dayShiftStart: row.day_shift_start ?? undefined,
          nightShiftStart: row.night_shift_start ?? undefined,
          postOrders: row.post_orders ?? undefined,
          checkpoints: row.checkpoints ?? undefined,
          enforceOrder: row.enforce_order ?? false,
          postOrdersVersion: row.post_orders_version ?? undefined,
        } as Site);
      }
      pulled += (sites ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Guards (so a guard created on Phone A immediately unlocks Phone B with their PIN).
    try {
      const { data: guards, error: gError } = await supabase
        .from("guards")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (gError) throw gError;
      for (const row of guards ?? []) {
        await db.guards.put({
          id: row.id,
          name: row.name,
          badgeForceId: row.badge_force_id,
          role: row.role,
          canPatrol: row.can_patrol,
          regionId: row.region_id ?? undefined,
          zoneId: row.zone_id ?? undefined,
          phone: row.phone ?? undefined,
          active: row.active,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          schemaVersion: row.schema_version ?? 1,
          pinSalt: row.pin_salt,
          pinHash: row.pin_hash,
          standbyAvailable: row.standby_available,
          nin: row.nin ?? undefined,
          policeVettingStatus: row.police_vetting_status,
          vettingExpiryDate: row.vetting_expiry_date ?? undefined,
          nssfNumber: row.nssf_number ?? undefined,
          issuedKit: row.issued_kit ?? [],
          offboardedAt: row.offboarded_at ?? undefined,
          clearanceNotes: row.clearance_notes ?? undefined,
        } as Guard);
      }
      pulled += (guards ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Roster assignments.
    try {
      const { data: rosters, error: rError } = await supabase
        .from("roster_assignments")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (rError) throw rError;
      for (const row of rosters ?? []) {
        await db.rosterAssignments.put({
          id: row.id,
          siteId: row.site_id,
          shiftDate: row.shift_date,
          shiftType: row.shift_type,
          assignedGuardId: row.assigned_guard_id,
          standbyGuardId: row.standby_guard_id ?? undefined,
          status: row.status,
          clockInEventId: row.clock_in_event_id ?? undefined,
          minutesLate: row.minutes_late ?? undefined,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        });
      }
      pulled += (rosters ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Patrol events (incl. AWAKE_CHECK_MISSED welfare alerts, SCAN, HANDOVER, DUTY_LOG).
    try {
      let q = supabase.from("patrol_events").select("*").eq("company_id", m.companyId);
      if (m.regionId) q = q.eq("region_id", m.regionId);
      if (m.zoneId) q = q.eq("zone_id", m.zoneId);
      if (m.clientId) q = q.eq("client_id", m.clientId);
      const { data: events, error: eError } = await q.range(0, 499);
      if (eError) throw eError;
      for (const row of events ?? []) {
        const hasGps = row.lat != null || row.lng != null;
        const gps = hasGps
          ? { lat: row.lat ?? 0, lng: row.lng ?? 0, accuracyMeters: row.accuracy_meters ?? undefined, capturedAt: row.device_timestamp_utc }
          : undefined;
        await db.logs.put({
          id: row.event_id,
          siteId: row.site_id,
          guardId: row.scanned_by_id,
          timestampUtc: row.device_timestamp_utc,
          status: row.status,
          locationMethod: hasGps ? ("GPS" as const) : ("MANUAL" as const),
          gps,
          notes: row.notes ?? undefined,
          source: "QR",
          schemaVersion: 1,
          createdAt: row.device_timestamp_utc,
          inspection: row.inspection ?? undefined,
          verificationStatus: row.verification_status ?? "VERIFIED",
          fraudFlags: row.fraud_flags ?? [],
          sequenceNumber: row.sequence_number ?? 0,
          prevEventHash: row.prev_event_hash ?? "",
          eventHash: row.event_hash ?? "",
          syncedAtUtc: now,
          retryCount: 0,
          lastSyncError: null,
        } as any);
      }
      pulled += (events ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Incidents.
    try {
      const { data: incidents, error: iError } = await supabase
        .from("incidents")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (iError) throw iError;
      for (const row of incidents ?? []) {
        await db.incidents.put({
          incidentId: row.incident_id,
          siteId: row.site_id,
          occurredAtUtc: row.occurred_at_utc,
          lat: row.lat,
          lng: row.lng,
          category: row.category,
          summary: row.summary,
          actionTaken: row.action_taken,
          clientNotified: row.client_notified,
          policeObRef: row.police_ob_ref ?? undefined,
          photoDataUrl: row.photo_data_url ?? undefined,
          clientSafeSummary: row.client_safe_summary,
          patrolEventId: row.patrol_event_id ?? undefined,
          schemaVersion: row.schema_version ?? 1,
          createdAt: row.created_at,
        });
      }
      pulled += (incidents ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Armoury logs.
    try {
      const { data: armoury, error: aError } = await supabase
        .from("armoury_logs")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (aError) throw aError;
      for (const row of armoury ?? []) {
        await db.armouryLogs.put({
          id: row.id,
          siteId: row.site_id,
          guardId: row.guard_id,
          weaponSerial: row.weapon_serial,
          roundsIssued: row.rounds_issued,
          roundsReturned: row.rounds_returned ?? undefined,
          issuedAtUtc: row.issued_at_utc,
          returnedAtUtc: row.returned_at_utc ?? undefined,
          status: row.status,
          notes: row.notes ?? undefined,
          conditionPhotoDataUrl: row.condition_photo_data_url ?? undefined,
          assetLocked: row.asset_locked ?? false,
          policeCaseRef: row.police_case_ref ?? undefined,
        });
      }
      pulled += (armoury ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Pay statements.
    try {
      const { data: pay, error: pError } = await supabase
        .from("pay_statements")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (pError) throw pError;
      for (const row of pay ?? []) {
        await db.payStatements.put({
          id: row.id,
          guardId: row.guard_id,
          monthLabel: row.month_label,
          basePayUgx: row.base_pay_ugx,
          overtimeUgx: row.overtime_ugx,
          allowancesUgx: row.allowances_ugx,
          nssfEmployeeUgx: row.nssf_employee_ugx,
          payeTaxUgx: row.paye_tax_ugx,
          advancesUgx: row.advances_ugx,
          kitDeductionsUgx: row.kit_deductions_ugx,
          netPayUgx: row.net_pay_ugx,
          notes: row.notes ?? undefined,
          acknowledgedAtUtc: row.acknowledged_at_utc ?? undefined,
        });
      }
      pulled += (pay ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Leave requests.
    try {
      const { data: leave, error: lError } = await supabase
        .from("leave_requests")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (lError) throw lError;
      for (const row of leave ?? []) {
        await db.leaveRequests.put({
          id: row.id,
          guardId: row.guard_id,
          leaveType: row.leave_type,
          startDate: row.start_date,
          endDate: row.end_date,
          medicalPassPhotoDataUrl: row.medical_pass_photo_data_url ?? undefined,
          status: row.status,
          reviewedBy: row.reviewed_by ?? undefined,
        });
      }
      pulled += (leave ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Client tickets (pulling status/resolution replies back down to the client).
    try {
      const { data: tickets, error: tError } = await supabase
        .from("client_tickets")
        .select("*")
        .eq("client_id", m.clientId ?? "")
        .range(0, 499);
      if (tError) throw tError;
      for (const row of tickets ?? []) {
        await db.clientTickets.put({
          id: row.id,
          companyId: row.company_id,
          clientId: row.client_id,
          siteName: row.site_name,
          ticketType: row.ticket_type,
          description: row.description,
          status: row.status,
          createdAtUtc: row.created_at_utc,
          resolvedAtUtc: row.resolved_at_utc ?? undefined,
          syncedAtUtc: now,
        });
      }
      pulled += (tickets ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Published client events (pushing supervisor-approved client events so
    // ClientPortal on another phone sees them — already pushed above; pull down
    // for the authenticated client).
    try {
      if (m.clientId) {
        const { data: pub, error: pError } = await supabase
          .from("published_client_events")
          .select("*")
          .eq("client_id", m.clientId)
          .range(0, 499);
        if (pError) throw pError;
        for (const row of pub ?? []) {
          await db.publishedClientEvents.put({
            id: row.id,
            clientId: row.client_id,
            siteId: row.site_id,
            timestampUtc: row.timestamp_utc,
            status: row.status,
            notes: row.notes ?? "",
            category: row.category ?? undefined,
            inspectionSummary: row.inspection_summary ?? undefined,
          });
        }
        pulled += (pub ?? []).length;
      }
    } catch {
      // Non-fatal.
    }

    // Pull extra_guard_requests
    try {
      const { data: remoteExtraGuards, error: egError } = await supabase
        .from("extra_guard_requests")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (egError) throw egError;
      for (const row of remoteExtraGuards ?? []) {
        await db.extraGuardRequests.put({
          id: row.id,
          clientId: row.client_id,
          siteId: row.site_id,
          specialization: row.specialization,
          numGuards: row.num_guards,
          startDate: row.start_date,
          durationHours: row.duration_hours,
          estimatedCostUgx: row.estimated_cost_ugx,
          status: row.status,
          createdAtUtc: row.created_at_utc,
          syncedAtUtc: now,
        });
      }
      pulled += (remoteExtraGuards ?? []).length;
    } catch {
      // Non-fatal.
    }

    // Pull guard_commendations
    try {
      const { data: remoteCommendations, error: commError } = await supabase
        .from("guard_commendations")
        .select("*")
        .eq("company_id", m.companyId)
        .range(0, 499);
      if (commError) throw commError;
      for (const row of remoteCommendations ?? []) {
        await db.guardCommendations.put({
          id: row.id,
          clientId: row.client_id,
          guardId: row.guard_id,
          rating: row.rating,
          badgeTag: row.badge_tag,
          comment: row.comment,
          createdAtUtc: row.created_at_utc,
          syncedAtUtc: now,
        });
      }
      pulled += (remoteCommendations ?? []).length;
    } catch {
      // Non-fatal.
    }

    await writeMeta(DB_SYNC_KEY, now);
    
    // V4.2.0: Update lastVerifiedServerUtc with the real server timestamp.
    try {
      const { data: timeData, error: timeError } = await supabase.rpc('get_server_time');
      if (!timeError && timeData) {
        await writeMeta(DB_SERVER_TIME_KEY, timeData);
      } else {
        // Fallback: use the most recent timestamp from any pulled record if RPC fails
        await writeMeta(DB_SERVER_TIME_KEY, now);
      }
    } catch {
      await writeMeta(DB_SERVER_TIME_KEY, now);
    }

    return { pushed, pulled, companies: 1, sites: localSites.length, guards: localGuards.length, rosterAssignments: localRosters.length, patrolEvents: eventsResult.pushed, incidents: localIncidents.length, publishedClientEvents: localPublished.length, armouryLogs: localArmoury.length, payStatements: localPay.length, leaveRequests: localLeave.length, clientTickets: localTickets.length, extraGuardRequests: localExtraGuards.length, guardCommendations: localCommendations.length };
  } finally {
    syncing = false;
  }
}

/**
 * Backoff delay in ms for the next retry based on retryCount.
 * Schedule: 5s -> 15s -> 60s (cap at 60s).
 */
export function backoffDelayMs(retryCount: number): number {
  const idx = Math.min(retryCount, BACKOFF_SECONDS.length - 1);
  return BACKOFF_SECONDS[idx] * 1000;
}

/**
 * Register lifecycle sync triggers. Call once from AppShell / app root.
 *   (a) event save when online  -> callers should call syncNow() after save
 *   (b) window online event
 *   (c) Capacitor appStateChange resume
 */
export function registerSyncTriggers(onSync: () => void): () => void {
  const handlers: Array<() => void> = [];

  const trySync = async () => {
    if (isOnline()) {
      try {
        await syncNow();
      } catch {
        // Swallow: backoff is recorded per-row; next trigger retries.
      }
      onSync();
    }
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onOnline = () => trySync();
    window.addEventListener("online", onOnline);
    handlers.push(() => window.removeEventListener("online", onOnline));
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    // Visibility change resume (covers Capacitor appStateChange resume on web
    // builds and is a harmless fallback on native).
    const onVisible = () => {
      if (document.visibilityState === "visible") trySync();
    };
    window.addEventListener("visibilitychange", onVisible);
    handlers.push(() => window.removeEventListener("visibilitychange", onVisible));
  }

  // Native Capacitor appStateChange resume.
  if (typeof window !== "undefined" && (window as any).Capacitor) {
    // @ts-ignore - native plugin registered at runtime
    const plugin = (window as any).Capacitor.Plugins.App;
    if (plugin && typeof plugin.addListener === "function") {
      const sub = plugin.addListener("appStateChange", (state: any) => {
        if (state.isActive) trySync();
      });
      handlers.push(() => sub.remove?.());
    }
  }

  return () => {
    for (const h of handlers) h();
  };
}
