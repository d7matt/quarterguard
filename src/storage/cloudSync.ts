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
import { getAuthContext, isSupabaseAuthenticated, signOutUser } from "../lib/auth";
import { listAuditEvents } from "../lib/audit";
import { listLogs, getDatabase } from "./dataService";
import { listExtraGuardRequests } from "./repositories/extraGuards";
import { listGuardCommendations } from "./repositories/commendations";
import { listObEntries } from "./repositories/occurrenceBook";
import { listFacilityChecks } from "./repositories/facilityChecks";
import * as map from "./cloudMapping";
import { getDeviceId } from "../lib/deviceId";
import { createId } from "../lib/id";
import { setOpsManagerPhone, setClientDeskPhone } from "../lib/whatsapp";
import { uploadIncidentPhoto } from "../lib/incidentMedia";
import { pushWelfareEvents, saveRemoteWelfare, isWelfareRow } from "../lib/welfare";
import type { CheckInLog } from "../types/domain";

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
let queue: Promise<unknown> = Promise.resolve();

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
  const ctx = getAuthContext();
  const companyId = ctx?.membership?.companyId;
  const unsynced = await countUnsyncedRecords(companyId);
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

/** Fast IndexedDB count of unsent rows where !syncedAtUtc across all tables.
 *  Optimized for Sign Out pre-check: runs a single Dexie count per table without
 *  fetching full rows, targeting < 10ms on typical setups.
 *  If companyId is provided, unsynced records belonging to other companies
 *  (i.e. demo seed records with different clientId) are excluded. */
function isDemoId(id: string | null | undefined): boolean {
  if (!id) return false;
  const lower = id.toLowerCase();
  return lower.startsWith("demo-") || lower.startsWith("seed-") || id.startsWith("comp-");
}

/** Count unsynced records, excluding any local demo seed records (id or companyId starting with "demo-" or "seed-", or comp- records from other companies).
 *  Fix Blocker #3: Dexie's .count() ignores filter callbacks — always use .filter().count() instead. */
export async function countUnsyncedRecords(companyId?: string): Promise<number> {
  const db = await getDatabase();
  const unsentTables = [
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
  let total = 0;
  for (const table of unsentTables) {
    try {
      // Fix Blocker #3: Never pass a filter callback to table.count(fn).
      // Dexie's .count() ignores arguments and returns total table count.
      // Use table.filter(fn).count() instead.
      const count = await table.filter((row: any) => {
        const synced = (row as { syncedAtUtc?: string | null })?.syncedAtUtc;
        // If a companyId is provided, exclude unsynced records that belong to
        // a different company (demo seed records with clientId != companyId).
        if (companyId && synced == null || synced === "") {
          const rowClientId = (row as any)?.clientId;
          if (rowClientId && isDemoId(rowClientId)) {
            return false; // skip demo/seed/comp- records from other companies
          }
          // Also exclude if row companyId doesn't match the real company
          if (rowClientId && rowClientId !== companyId) {
            return false;
          }
        }
        // Additionally, always skip rows whose own id starts with demo- or seed-
        const rowId = (row as any)?.id;
        if (isDemoId(rowId)) {
          return false;
        }
        return synced == null || synced === "";
      }).count();
      total += Number(count);
    } catch {
      // Best-effort: skip tables that fail (e.g. missing columns in older schemas).
    }
  }
  // Welfare meta rows
  try {
    const welfareMetaRows = await db.meta.filter((r: any) => r.key.startsWith("welfare-out:")).toArray();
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
  } catch {
    // Best-effort.
  }
  // Audit events from localStorage
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem("askaripulse:auditEvents");
      if (raw) {
        const auditRows = JSON.parse(raw) as unknown[];
        if (Array.isArray(auditRows)) {
          const isUnsent = (row: unknown): boolean => {
            const synced = (row as { syncedAtUtc?: string | null })?.syncedAtUtc;
            return synced == null || synced === "";
          };
          // If companyId provided, only count audit rows belonging to this company
          // and exclude demo/seed IDs.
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
 * Runs only the upload/push steps—skipping all 20+ download pull queries.
 * Wrapped in a 4-second timeout. Returns the unsynced count after push.
 */
export async function pushUnsyncedOnly(): Promise<number> {
  const TIMEOUT_MS = 4000;
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error("pushUnsyncedOnly timed out after 4s")), TIMEOUT_MS);
  });

  // Run the push steps that upload only, without any download queries.
  // We execute the core unsynced events push (the most expensive part) but skip
  // syncTable/download pull steps entirely.
  const db = await getDatabase();

  // Step 1: Push unsynced patrol events (the primary unsynced rows)
  let unsentCount = 0;
  try {
    const { pushed } = await Promise.race([pushUnsyncedEvents(), timeout]);
    unsentCount += pushed;
  } catch (_) {
    // Timeout or error: keep going; count what we can.
  }

  // Step 2: Push unsynced welfare events
  try {
    const welfarePushed = await Promise.race([pushWelfareEvents((await getDatabase()).name ?? ""), timeout]);
    unsentCount += welfarePushed;
  } catch (_) {
    // Ignore timeout/error on welfare.
  }

  // Step 3: Push unsynced incidents (without download pull)
  try {
    const incidents = await db.incidents.toArray();
    const unsyncedIncidents = incidents.filter((i: any) => !i.syncedAtUtc);
    unsentCount += unsyncedIncidents.length;
    const now = nowIso();
    const tableApi = supabase?.from("incidents") as any;
    for (const inc of unsyncedIncidents) {
      if (!tableApi) break;
      let err: any = null;
      try {
        if (typeof tableApi.insert === "function") {
          err = (await tableApi.insert(map.incidentToRow(inc, (await getAuthContext())?.userId ?? "", now)))?.error ?? null;
        } else {
          err = (await tableApi.upsert([map.incidentToRow(inc, (await getAuthContext())?.userId ?? "", now)], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
        }
      } catch (e) {
        err = e;
      }
      if (!err || err.code === "23505") {
        await db.incidents.put({ ...inc, syncedAtUtc: now });
      }
    }
  } catch (_) {
    // Best-effort.
  }

  // Step 4: Push unsynced visitor logs (without download pull)
  try {
    const visitors = await db.visitorLogs.toArray();
    const unsyncedVisitors = visitors.filter((v: any) => !v.syncedAtUtc);
    unsentCount += unsyncedVisitors.length;
    const now = nowIso();
    const tableApi = supabase?.from("visitor_logs") as any;
    const ctx = getAuthContext();
    for (const v of unsyncedVisitors) {
      if (!tableApi) break;
      const payload = map.visitorLogToRow(v, (await getDatabase())?.name ?? "", ctx?.userId ?? "");
      let err: any = null;
      try {
        if (typeof tableApi.insert === "function") {
          err = (await tableApi.insert(payload))?.error ?? null;
        } else {
          err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
        }
      } catch (e) {
        err = e;
      }
      if (!err || err.code === "23505") {
        await db.visitorLogs.put({ ...v, syncedAtUtc: now });
      }
    }
  } catch (_) {
    // Best-effort.
  }

  return unsentCount;
}

const OPTIONAL_NEW_COLUMNS = new Set([
  "specialization",
  "career_rank",
  "parade_cutoff_local",
  "updated_at",
]);

const PROTECTED_SCHEMA_COLUMNS = new Set([
  "monthly_rate_ugx",
  "monthly_guard_wage_cost_ugx",
  "monthly_kit_overhead_ugx",
  "personal_phone",
]);

function extractMissingColumn(err: any): string | null {
  const msg = String(err?.message ?? "");
  const match =
    msg.match(/has no column ([a-z0-9_]+)/i) ??
    msg.match(/no column ([a-z0-9_]+)/i) ??
    msg.match(/Could not find the '([a-z0-9_]+)' column/i) ??
    msg.match(/column "([a-z0-9_]+)" of relation/i);
  return match ? match[1] : null;
}

/**
 * Upsert rows. If the database rejects the batch, retry one row at a time so a single
 * bad record cannot block the rest. Returns the ids that did NOT upload.
 */
export async function upsertRows(
  table: string,
  rows: Record<string, any>[],
  options: { onConflict: string; ignoreDuplicates?: boolean },
): Promise<Map<string, string>> {
  const failed = new Map<string, string>();
  if (!rows.length || !supabase) return failed;
  const send = async (batch: Record<string, any>[]): Promise<any> => {
    let payload = batch;
    for (let attempt = 0; attempt <= OPTIONAL_NEW_COLUMNS.size; attempt += 1) {
      let error: any;
      try {
        error = (await supabase!.from(table).upsert(payload, options)).error;
      } catch (e) {
        return e;
      }
      if (!error) return null;
      const missingCol = extractMissingColumn(error);
      if (missingCol && PROTECTED_SCHEMA_COLUMNS.has(missingCol)) {
        return new Error(
          `Schema warning on ${table}: required column '${missingCol}' is missing on the server. Apply latest DB migration before syncing this field.`,
        );
      }
      if (missingCol && OPTIONAL_NEW_COLUMNS.has(missingCol)) {
        payload = payload.map((row) => {
          const copy = { ...row };
          delete copy[missingCol];
          return copy;
        });
        continue;
      }
      return error;
    }
    return null;
  };
  const error = await send(rows);
  if (!error) return failed;
  // Only a database rejection carries a code. A network failure does not: keep everything queued.
  for (const row of rows) {
    const rowError = error.code && rows.length > 1 ? await send([row]) : error;
    if (rowError) failed.set(row[options.onConflict], rowError.message || String(rowError));
  }
  return failed;
}

/**
 * Push unsynced patrol events. Idempotent: replays are ignored on event_id.
 */
export async function pushUnsyncedEvents(): Promise<{ pushed: number; failed: number }> {
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated() || !isOnline()) {
    return { pushed: 0, failed: 0 };
  }
  const m = getAuthContext()?.membership;
  if (!m) return { pushed: 0, failed: 0 };
  if (!m.companyId || m.companyId === "comp-demo") {
    throw new Error("Sync aborted: no real companyId in the authenticated session.");
  }

  const unsynced = (await listLogs()).filter((l) => l.syncedAtUtc == null);
  if (unsynced.length === 0) return { pushed: 0, failed: 0 };

  const rows = unsynced.map((l: CheckInLog & Record<string, any>) =>
    map.eventToRow(l, {
      companyId: m.companyId,
      regionId: m.regionId,
      zoneId: m.zoneId,
      clientId: m.clientId,
      deviceId: getDeviceId(),
    }),
  );

  const failed = new Map<string, string>();
  if (m.role === "GUARD") {
    // GUARD role: use server-side submit_patrol_event RPC so QR scans / SOS upload
    // cleanly through the gate-code / pin-verified validation layer.
    const insertOne = async (row: Record<string, any>): Promise<any> => {
      try {
        const { data, error } = await supabase!.rpc("submit_patrol_event", {
          p_event_id: row.event_id,
          p_company_id: row.company_id,
          p_region_id: row.region_id,
          p_zone_id: row.zone_id,
          p_client_id: row.client_id,
          p_site_id: row.site_id,
          p_device_id: row.device_id ?? getDeviceId(),
          p_sequence_number: row.sequence_number ?? 0,
          p_prev_event_hash: row.prev_event_hash ?? "",
          p_event_hash: row.event_hash ?? "",
          p_kind: row.kind ?? "SCAN",
          p_source: row.source ?? "MANUAL_SITE",
          p_scanned_by_id: row.scanned_by_id,
          p_guard_on_post_id: row.guard_on_post_id,
          p_device_timestamp_utc: row.device_timestamp_utc,
          p_device_upload_utc: row.device_upload_utc ?? new Date().toISOString(),
          p_lat: row.lat ?? null,
          p_lng: row.lng ?? null,
          p_accuracy_meters: row.accuracy_meters ?? null,
          p_distance_from_site_meters: row.distance_from_site_meters ?? null,
          p_fraud_flags: row.fraud_flags ?? [],
          p_status: row.status ?? "ALL_CLEAR",
          p_notes: row.notes ?? "",
          p_inspection: row.inspection ?? null,
          p_gate_code_or_qr: row.gate_code_or_qr ?? "",
          p_guard_pin: row.guard_pin ?? "",
          p_client_safe_summary: row.client_safe_summary ?? null,
        });
        // V5.4.0: Check data?.ok === true directly from the RPC response
        // (never trying to .select() back from patrol_events as a GUARD).
        if (data?.ok === true) {
          // Update local verificationStatus from the RPC result
          row.verification_status = data.verificationStatus;
          // Persist verificationStatus to local DB so it survives dedup loop reloads
          await db.logs.update(row.event_id, { verificationStatus: data.verificationStatus } as any);
        }
        return { data, error };
      } catch (e) {
        return { data: null, error: e };
      }
    };
    // Push each row individually through the RPC for idempotency and gate-code validation.
    // This also ensures 23505 duplicates are handled server-side.
    for (const row of rows) {
      const result = await insertOne(row);
      // V5.4.0: If the RPC returns ok === true, treat as success (already synced).
      if (result.data?.ok === true) {
        // Server confirmed — mark locally as synced; verificationStatus updated from data.verificationStatus below.
        continue;
      }
      const err = result.error;
      if (err) {
        // If the RPC returns a 23505-like duplicate error, treat it as success (already synced).
        const errMsg = String(err?.message ?? err ?? "");
        if (errMsg.includes("23505") || errMsg.includes("duplicate key") || errMsg.includes("already exists")) {
          // Server says it's already synced — mark locally as synced.
          continue;
        }
        failed.set(row.event_id, errMsg || String(err));
      } else {
        // Successfully uploaded; mark locally as synced.
        // verificationStatus will be updated from data.verificationStatus below after the dedup loop.
      }
    }
  } else {
    // Non-GUARD roles use the standard upsert path with event_id conflict handling.
    const upsertFailed = await upsertRows("patrol_events", rows, { onConflict: "event_id", ignoreDuplicates: true });
    for (const [k, v] of upsertFailed.entries()) failed.set(k, v);
  }

  // Post-sync 23505 dedup check: for any rows where the upsert/RPC may have silently
  // treated a duplicate as success, verify the event_id actually exists on the server
  // before marking the local row as synced. This prevents phantom "synced" rows
  // when the server rejected the row but the local count still shows unsent.
  const db = await getDatabase();
  const now = nowIso();
  for (const l of unsynced) {
    const existingError = failed.get(l.id);
    // If we already have an error from the RPC path, keep it.
    if (existingError && m.role !== "GUARD") {
      await db.logs.update(l.id, (existingError
        ? { retryCount: (l.retryCount ?? 0) + 1, lastSyncError: existingError, syncedAtUtc: null }
        : { syncedAtUtc: now, retryCount: 0, lastSyncError: null }) as any);
      continue;
    }
    // For GUARD role using the RPC path, or for any row where we need to verify 23505 handling:
    // Query the server patrol_events by event_id to confirm the exact event exists.
    // We do a lightweight check: attempt to fetch the event; if it exists, treat as synced.
    // This is best-effort and only runs when the server might have 23505 behavior.
    try {
      const { data, error } = await supabase!
        .from("patrol_events")
        .select("event_id")
        .eq("event_id", l.id)
        .eq("company_id", m.companyId)
        .maybeSingle();
      if (error) {
        // Server query failed — keep the error state and retry later.
        await db.logs.update(l.id, (error
          ? { retryCount: (l.retryCount ?? 0) + 1, lastSyncError: error.message || String(error), syncedAtUtc: null }
          : { syncedAtUtc: now, retryCount: 0, lastSyncError: null }) as any);
        continue;
      }
      if (data) {
        // Server has this event_id → treat as successfully synced.
        await db.logs.update(l.id, { syncedAtUtc: now, retryCount: 0, lastSyncError: null } as any);
        // Remove any prior error entry for this event_id since it's now confirmed synced.
        failed.delete(l.id);
      } else {
        // Server does NOT have this event_id — keep it unsent and increment retry.
        await db.logs.update(l.id, (error
          ? { retryCount: (l.retryCount ?? 0) + 1, lastSyncError: existingError || "event_id not found on server", syncedAtUtc: null }
          : { retryCount: (l.retryCount ?? 0) + 1, lastSyncError: "event_id not found on server", syncedAtUtc: null }) as any);
      }
    } catch (e) {
      // Network/error — best-effort: keep row unsent and retry later.
      await db.logs.update(l.id, { retryCount: (l.retryCount ?? 0) + 1, lastSyncError: String(e), syncedAtUtc: null } as any);
    }
  }
  return { pushed: unsynced.length - failed.size, failed: failed.size };
}

export interface SyncAllResult {
  pushed: number;
  pulled: number;
  patrolEvents: number;
  errors: string[];
}

// These mirror the row level security policies in the database.
const FIELD_STAFF = ["DIRECTOR", "REGIONAL_MANAGER", "MANAGER", "SUPERVISOR", "DUTY_OFFICER"];
const PAY_WRITERS = ["DIRECTOR", "REGIONAL_MANAGER", "MANAGER"];
const LEAVE_WRITERS = ["DIRECTOR", "REGIONAL_MANAGER", "MANAGER", "SUPERVISOR"];

const PAGE = 500;
const OWNER_KEY = "askaripulse:ownerCompany";

const OPTIONAL_GUARD_SELECT_COLUMNS = new Set([
  "specialization",
  "career_rank",
  "completed_drills_count",
  "training_completed",
  "is_standby",
  "personal_phone",
]);

async function fetchAll(table: string, column: string, value: string, idColumn = "id", columns = "*"): Promise<any[]> {
  let activeColumns = columns;
  const all: any[] = [];
  for (let from = 0; ; from += PAGE) {
    let data: any[] | null = null;
    let error: any = null;
    for (let attempt = 0; attempt <= OPTIONAL_GUARD_SELECT_COLUMNS.size; attempt += 1) {
      const res = await supabase!
        .from(table)
        .select(activeColumns)
        .eq(column, value)
        .order(idColumn)
        .range(from, from + PAGE - 1);
      data = res.data;
      error = res.error;
      if (!error) break;
      const missingCol = extractMissingColumn(error);
      if (activeColumns !== "*" && missingCol && OPTIONAL_GUARD_SELECT_COLUMNS.has(missingCol)) {
        activeColumns = activeColumns
          .split(",")
          .map((c) => c.trim())
          .filter((c) => c !== missingCol)
          .join(", ");
        continue;
      }
      break;
    }
    if (error) throw error;
    all.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return all;
  }
}

const GUARD_SYNC_COLUMNS =
  "id, company_id, region_id, zone_id, full_name, force_number, specialization, career_rank, completed_drills_count, police_vetting_status, vetting_expiry_date, training_completed, is_standby, standby_available, issued_kit, personal_phone, is_active, updated_at";

const later = (a?: string | null, b?: string | null) => new Date(a ?? 0).getTime() > new Date(b ?? 0).getTime();

interface TableSync {
  table: string;
  local: any; // Dexie table
  key?: string; // local primary key
  columns?: string; // explicit select column list (defaults to "*")
  write: string[];
  toRow: (item: any) => Record<string, any>;
  fromRow: (row: any, old: any) => any;
  /** Should this local item replace what the server has? Items the server lacks are always sent. */
  localWins?: (item: any, row: any) => boolean;
}

/** Download first, send only what is newly created offline or modified since last pull, then let server updated_at win on conflict. */
async function syncTable(t: TableSync, companyId: string, role: string, result: SyncAllResult, lastPullAt?: string | null) {
  const key = t.key ?? "id";
  const rows = await fetchAll(t.table, "company_id", companyId, "id", t.columns ?? "*");
  const remote = new Map(rows.map((r) => [r.id, r]));
  const items: any[] = await t.local.toArray();
  const sent = new Set<string>();

  if (t.write.includes(role)) {
    const outgoing = items.filter((i) => {
      const row = remote.get(i[key]);
      if (!row) return true; // Newly created offline
      // Only upload existing server rows if unsent locally (!i.syncedAtUtc) or modified since the last server pull
      // AND allowed to win under the table's conflict rule.
      const localTs = i.updatedAt ?? i.updatedAtUtc ?? i.createdAt;
      const modifiedSincePull = !i.syncedAtUtc || !lastPullAt || (Boolean(localTs) && later(localTs, lastPullAt));
      if (!modifiedSincePull) return false;
      return t.localWins?.(i, row) ?? false;
    });
    const failed = await upsertRows(t.table, outgoing.map(t.toRow), { onConflict: "id" });
    const now = nowIso();
    for (const item of outgoing) {
      if (!failed.has(item[key])) {
        sent.add(item[key]);
        await t.local.put({ ...item, syncedAtUtc: now });
      }
    }
    result.pushed += sent.size;
    if (failed.size) result.errors.push(`${t.table}: ${failed.size} not uploaded (${[...failed.values()][0]})`);
  }

  const nowPull = nowIso();
  const mine = new Map(items.map((i) => [i[key], i]));
  for (const row of rows) {
    if (sent.has(row.id)) continue;
    const old = mine.get(row.id);
    // H5: Never overwrite local Dexie rows with unsent edits (!old.syncedAtUtc) during cloud download.
    if (old && !old.syncedAtUtc) continue;
    // Server Postgres now() / updated_at always wins on conflict for existing server rows.
    await t.local.put({ ...t.fromRow(row, old), syncedAtUtc: nowPull });
    result.pulled += 1;
  }
}

async function syncTickets(companyId: string, role: string, clientId: string | null, result: SyncAllResult) {
  const db = await getDatabase();
  const isClient = role === "CLIENT";
  if (isClient ? !clientId : !FIELD_STAFF.includes(role)) return;
  const now = nowIso();

  // Tickets written by older builds used ids the database cannot store.
  for (const t of await db.clientTickets.toArray()) {
    if (/^ticket-\d+$/.test(t.id)) {
      await db.clientTickets.delete(t.id);
      await db.clientTickets.put({ ...t, id: createId(), syncedAtUtc: null });
    }
  }

  const waiting = (await db.clientTickets.toArray()).filter(
    (t) => t.syncedAtUtc == null && (!isClient || t.clientId === clientId),
  );
  const failed = await upsertRows(
    "client_tickets",
    waiting.map((t) => map.ticketToRow(t, companyId)),
    { onConflict: "id", ignoreDuplicates: isClient },
  );
  for (const t of waiting) {
    if (!failed.has(t.id)) {
      await db.clientTickets.update(t.id, { syncedAtUtc: now });
      result.pushed += 1;
    }
  }
  if (failed.size) result.errors.push(`client_tickets: ${[...failed.values()][0]}`);

  const rows = await fetchAll("client_tickets", isClient ? "client_id" : "company_id", isClient ? clientId! : companyId);
  for (const row of rows) {
    if (failed.has(row.id)) continue;
    await db.clientTickets.put(map.ticketFromRow(row, now));
    result.pulled += 1;
  }
}

async function pullForClient(companyId: string, clientId: string, result: SyncAllResult) {
  const db = await getDatabase();
  const now = nowIso();

  // V5.0.0: Pull the client's assigned sites via get_client_portal_sites RPC (with table fallback).
  try {
    let loadedViaRpc = false;
    if (typeof (supabase as any)?.rpc === "function") {
      const { data: rpcSites, error: rpcErr } = await (supabase as any).rpc("get_client_portal_sites");
      if (!rpcErr && Array.isArray(rpcSites)) {
        for (const r of rpcSites) {
          const existing = await db.sites.get(r.id);
          await db.sites.put({ ...map.siteFromRow(r, existing), syncedAtUtc: now } as any);
          result.pulled += 1;
        }
        loadedViaRpc = true;
      }
    }
    if (!loadedViaRpc) {
      for (const r of await fetchAll("sites", "client_id", clientId)) {
        const existing = await db.sites.get(r.id);
        await db.sites.put({ ...map.siteFromRow(r, existing), syncedAtUtc: now } as any);
        result.pulled += 1;
      }
    }
  } catch {
    // Non-fatal: older schemas/RLS may restrict sites reads.
  }

  // Pull safe active guard names only (no NIN, NSSF, PIN, or phone).
  try {
    const { data: safeGuards, error: gErr } = await supabase!
      .from("guards")
      .select("id, full_name, force_number")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .range(0, PAGE - 1);
    if (!gErr && safeGuards) {
      for (const g of safeGuards) {
        await db.guards.put({
          id: String(g.id),
          name: String(g.full_name ?? "Guard"),
          badgeForceId: String(g.force_number ?? ""),
          role: "GUARD",
          pinSalt: "",
          pinHash: "",
          active: true,
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
          syncedAtUtc: now,
        });
        result.pulled += 1;
      }
    }
  } catch {
    // Non-fatal: keep existing local guard cache.
  }

  // Upload extra_guard_requests and guard_commendations submitted from CLIENT device (C5).
  const localSites = await db.sites.toArray();
  const sitesById = new Map(localSites.map((s) => [s.id, s]));
  const localGuards = await db.guards.toArray();
  const guardsById = new Map(localGuards.map((g) => [g.id, g]));

  try {
    const localExtraGuards = (await listExtraGuardRequests()).filter(
      (e) => e.clientId === clientId && e.syncedAtUtc == null,
    );
    if (localExtraGuards.length > 0) {
      const failed = await upsertRows(
        "extra_guard_requests",
        localExtraGuards.map((e) => {
          const site = sitesById.get(e.siteId);
          return map.extraGuardRequestToRow(e, companyId, {
            clientName: site?.clientName,
            siteName: site?.name,
          });
        }),
        { onConflict: "id" },
      );
      for (const e of localExtraGuards) {
        if (!failed.has(e.id)) {
          await db.extraGuardRequests.update(e.id, { syncedAtUtc: now });
          result.pushed += 1;
        }
      }
    }

    const { data: remoteExtraGuards, error: egErr } = await supabase!
      .from("extra_guard_requests")
      .select("*")
      .eq("client_id", clientId)
      .range(0, PAGE - 1);
    if (!egErr && remoteExtraGuards) {
      for (const row of remoteExtraGuards) {
        const localRow = await db.extraGuardRequests.get(row.id);
        if (localRow && !localRow.syncedAtUtc) continue;
        await db.extraGuardRequests.put(map.extraGuardRequestFromRow(row, now));
        result.pulled += 1;
      }
    }
  } catch {
    // Non-fatal: extra_guard_requests table may not exist in older schemas.
  }

  try {
    const localCommendations = (await listGuardCommendations()).filter(
      (c) => c.clientId === clientId && c.syncedAtUtc == null,
    );
    if (localCommendations.length > 0) {
      const clientSite = localSites.find((s) => s.clientId === clientId) ?? localSites[0];
      const failed = await upsertRows(
        "guard_commendations",
        localCommendations.map((c) => {
          const guard = guardsById.get(c.guardId);
          return {
            id: c.id,
            client_id: c.clientId,
            company_id: companyId,
            guard_id: c.guardId,
            guard_name: guard?.name ?? "Guard",
            site_name: clientSite?.name ?? "Site",
            rating: c.rating,
            badge_tag: c.badgeTag,
            comment: c.comment,
            created_at_utc: c.createdAtUtc,
          };
        }),
        { onConflict: "id" },
      );
      for (const c of localCommendations) {
        if (!failed.has(c.id)) {
          await db.guardCommendations.update(c.id, { syncedAtUtc: now });
          result.pushed += 1;
        }
      }
    }

    const { data: remoteCommendations, error: commErr } = await supabase!
      .from("guard_commendations")
      .select("*")
      .eq("client_id", clientId)
      .range(0, PAGE - 1);
    if (!commErr && remoteCommendations) {
      for (const row of remoteCommendations) {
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
        result.pulled += 1;
      }
    }
  } catch {
    // Non-fatal: guard_commendations table may not exist in older schemas.
  }

  for (const r of await fetchAll("published_client_events", "client_id", clientId)) {
    await db.publishedClientEvents.put({
      id: r.id,
      clientId: r.client_id,
      siteId: r.site_name,
      timestampUtc: r.occurred_at_utc,
      status: r.event_kind,
      notes: r.client_summary,
      category: r.event_kind,
      inspectionSummary: r.action_taken ?? undefined,
      verificationStatus: r.verification_status ?? undefined,
      syncedAtUtc: now,
    });
    result.pulled += 1;
  }
  for (const r of await fetchAll("client_notifications", "client_id", clientId)) {
    await db.clientNotifications.put({
      id: r.id,
      clientId: r.client_id,
      title: r.title,
      message: r.body,
      createdAtUtc: r.created_at,
      status: r.read_at ? "READ" : "UNREAD",
      acknowledgedAtUtc: r.acknowledged_at ?? undefined,
      syncedAtUtc: now,
    });
    result.pulled += 1;
  }
  // client_contracts is not downloaded: its columns do not match what the screen expects.
  // V4.4.0: Pull published facility care checks for the client portal (non-fatal if table not yet created).
  try {
    for (const r of await fetchAll("facility_checks", "client_id", clientId)) {
      if (!r.published_to_client) continue;
      await db.facilityChecks.put(map.facilityCheckFromRow(r, now));
      result.pulled += 1;
    }
  } catch {
    // Non-fatal: facility_checks table may not exist in older schemas.
  }

  // V4.6.0: Pull published rapid response dispatches for the client portal (non-fatal if table not yet created).
  try {
    for (const r of await fetchAll("rapid_response_dispatches", "client_id", clientId)) {
      if (!r.published_to_client) continue;
      await db.rapidResponseDispatches.put(map.fromRemoteRapidResponse(r, now));
      result.pulled += 1;
    }
  } catch {
    // Non-fatal: rapid_response_dispatches table may not exist in older schemas.
  }
}

const PATROL_SEQ_CURSOR_KEY = (companyId: string) => `zamu_last_patrol_seq:${companyId}`;
const PATROL_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function readPatrolServerSeqCursor(companyId: string): number | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(PATROL_SEQ_CURSOR_KEY(companyId));
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writePatrolServerSeqCursor(companyId: string, seq: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(PATROL_SEQ_CURSOR_KEY(companyId), String(seq));
  } catch {
    // Ignore storage quota errors.
  }
}

async function fetchPatrolEventsIncremental(companyId: string): Promise<{ rows: any[]; maxSeq: number | null }> {
  const cursor = readPatrolServerSeqCursor(companyId);
  const cutoffIso = new Date(Date.now() - PATROL_RETENTION_MS).toISOString();
  const rows: any[] = [];
  let maxSeq: number | null = cursor;

  for (let from = 0; ; from += PAGE) {
    let q: any = supabase!.from("patrol_events").select("*").eq("company_id", companyId);
    let usedCursorOrCutoff = false;

    if (cursor !== null && typeof q.gt === "function") {
      q = q.gt("server_seq", cursor);
      usedCursorOrCutoff = true;
    } else if (cursor === null && typeof q.gte === "function") {
      q = q.gte("device_timestamp_utc", cutoffIso);
      usedCursorOrCutoff = true;
    }

    if (typeof q.order === "function") {
      q = q.order(usedCursorOrCutoff && cursor !== null ? "server_seq" : "event_id", { ascending: true });
    }

    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!data?.length) break;

    for (const row of data) {
      rows.push(row);
      const seqNum = typeof row.server_seq === "number" ? row.server_seq : Number.parseInt(String(row.server_seq ?? ""), 10);
      if (Number.isFinite(seqNum) && (maxSeq === null || seqNum > maxSeq)) {
        maxSeq = seqNum;
      }
    }

    if (data.length < PAGE) break;
  }

  return { rows, maxSeq };
}

async function pullEvents(companyId: string, result: SyncAllResult) {
  const db = await getDatabase();
  const now = nowIso();
  const { rows, maxSeq } = await fetchPatrolEventsIncremental(companyId);

  for (const row of rows) {
    if (isWelfareRow(row)) {
      await saveRemoteWelfare(row);
      continue;
    }
    // Events never change, so never overwrite the copy that has the local extras.
    if (await db.logs.get(row.event_id)) continue;
    await db.logs.put(map.eventFromRow(row, now) as any);
    result.pulled += 1;
  }

  if (maxSeq !== null) {
    writePatrolServerSeqCursor(companyId, maxSeq);
  }

  // Prune ONLY synced local patrol logs older than 30 days to keep IndexedDB fast.
  try {
    const cutoffMs = Date.now() - PATROL_RETENTION_MS;
    const allLogs = await db.logs.toArray();
    const staleSyncedIds = allLogs
      .filter((l: any) => {
        if (!l.syncedAtUtc) return false;
        const ts = new Date(l.timestampUtc ?? 0).getTime();
        return Number.isFinite(ts) && ts > 0 && ts < cutoffMs;
      })
      .map((l: any) => l.id);
    if (staleSyncedIds.length > 0) {
      await db.logs.bulkDelete(staleSyncedIds);
    }
  } catch {
    // Non-fatal: skip pruning if Dexie query fails.
  }
}

async function runSync(): Promise<SyncAllResult> {
  const result: SyncAllResult = { pushed: 0, pulled: 0, patrolEvents: 0, errors: [] };
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated() || !isOnline()) return result;
  const ctx = getAuthContext();
  const m = ctx?.membership;
  if (!m?.companyId || m.companyId === "comp-demo") {
    throw new Error("Sync aborted: no real companyId in the authenticated session.");
  }
  const { companyId, role } = m;
  const db = await getDatabase();

  // Records made under one company must never be uploaded into another.
  const owner = await readMeta(OWNER_KEY);
  if (owner && owner !== companyId) {
    throw new Error("This phone holds another company's records. Clear the app's data before syncing.");
  }
  await writeMeta(OWNER_KEY, companyId);

  // H1: Re-check user_memberships.is_active during syncAll(). Because RLS hides is_active = false rows,
  // a successful query returning 0 rows means the account is revoked — wipe local data and sign out immediately.
  // M2: Verify an active Supabase auth session token first so an expired token is never mistaken for revocation.
  if (ctx?.userId && supabase) {
    try {
      let hasActiveSession = true;
      if (typeof supabase.auth?.getSession === "function") {
        const { data: sessionData } = await supabase.auth.getSession();
        hasActiveSession = Boolean(sessionData?.session?.access_token);
      }
      if (hasActiveSession) {
        const { data: membershipRow, error: memErr } = await supabase
          .from("user_memberships")
          .select("is_active")
          .eq("user_id", ctx.userId)
          .eq("company_id", companyId)
          .maybeSingle?.() ?? await supabase
          .from("user_memberships")
          .select("is_active")
          .eq("user_id", ctx.userId)
          .range(0, 0);
        const row = Array.isArray(membershipRow) ? membershipRow[0] : membershipRow;
        const isEmpty = !membershipRow || (Array.isArray(membershipRow) && membershipRow.length === 0) || !row;
        if (!memErr && (isEmpty || (row as { is_active?: boolean }).is_active === false)) {
          await signOutUser({ skipFlush: true, isRevocation: true });
          throw new Error("Access Revoked — Contact HQ Admin");
        }
      }
    } catch (e: any) {
      if (e?.message?.includes("Access Revoked")) throw e;
      // Non-fatal if table or column is unavailable (e.g. offline/older schema/test mock).
    }
  }

  // One failing table must not stop the others.
  const step = async (name: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e: any) {
      result.errors.push(`${name}: ${e?.message ?? e}`);
    }
  };

  const lastPullAt = await readMeta(DB_SYNC_KEY);

  if (role === "CLIENT") {
    await step("client_tickets", () => syncTickets(companyId, role, m.clientId, result));
    if (m.clientId) await step("client data", () => pullForClient(companyId, m.clientId!, result));
  } else {
    const table = (t: TableSync) => step(t.table, () => syncTable(t, companyId, role, result, lastPullAt));
    const newer = (item: any, row: any) => later(item.updatedAt, row.updated_at);

    // Sites and guards go first: events, rosters and the rest refer to them.
    if (role === "GUARD") {
      // H2: Guards load active sites via RPC without requiring direct sites table access.
      // V5.4.0: Also capture gateCodeHash from RPC for offline QR/gateCode matching.
      await step("sites (guard RPC)", async () => {
        const { data, error } = await supabase!.rpc("get_guard_portal_sites");
        if (error) throw error;
        const rows = Array.isArray(data) ? data : [];
        const now = nowIso();
        const existingById = new Map((await db.sites.toArray()).map((s) => [s.id, s]));
        for (const row of rows) {
          const old = existingById.get(row.id) as any;
          // H5: Never overwrite local Dexie rows with unsent edits.
          if (old && !old.syncedAtUtc) continue;
          // Map gateCodeHash from RPC response to local site record
          const siteData = map.siteFromRow(row, old);
          // Store gateCodeHash on the site if the RPC provides it
          if (row.gateCodeHash) {
            siteData.gateCodeHash = row.gateCodeHash;
          }
          await db.sites.put({ ...siteData, syncedAtUtc: now } as any);
          result.pulled += 1;
        }
      });
    } else {
      await table({ table: "sites", local: db.sites, write: FIELD_STAFF, localWins: newer,
        toRow: (s) => map.siteToRow(s, companyId), fromRow: map.siteFromRow });
    }
    await table({ table: "guards", local: db.guards, columns: GUARD_SYNC_COLUMNS, write: FIELD_STAFF, localWins: newer,
      toRow: (g) => map.guardToRow(g, companyId), fromRow: map.guardFromRow });

    await step("patrol_events upload", async () => {
      const r = await pushUnsyncedEvents();
      result.pushed += r.pushed;
      result.patrolEvents = r.pushed;
      if (r.failed) result.errors.push(`patrol_events: ${r.failed} not uploaded`);
    });
    await step("welfare upload", async () => { result.pushed += await pushWelfareEvents(companyId); });
    await step("patrol_events download", () => pullEvents(companyId, result));

    await table({ table: "roster_assignments", local: db.rosterAssignments, write: FIELD_STAFF, localWins: newer,
      toRow: (a) => map.rosterToRow(a, companyId), fromRow: map.rosterFromRow });
    if (role === "GUARD") {
      // Guards can submit incidents (insert-only; cannot update/close other people's incidents).
      await step("incidents upload (GUARD)", async () => {
        const unsyncedIncidents = (await db.incidents.toArray()).filter((i) => !i.syncedAtUtc);
        if (unsyncedIncidents.length === 0) return;
        const now = nowIso();
        const tableApi = supabase!.from("incidents") as any;
        for (const inc of unsyncedIncidents) {
          let currentInc = inc;
          if (currentInc.photoDataUrl && !currentInc.photoPath) {
            const uploadedPath = await uploadIncidentPhoto(currentInc.photoDataUrl, currentInc.incidentId);
            if (uploadedPath) {
              currentInc = { ...currentInc, photoPath: uploadedPath, photoUrl: uploadedPath };
              await db.incidents.put(currentInc);
            }
          }
          const payload = map.incidentToRow(currentInc, companyId, ctx!.userId);
          let err: any = null;
          try {
            if (typeof tableApi.insert === "function") {
              err = (await tableApi.insert(payload))?.error ?? null;
            } else {
              err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
            }
          } catch (e) {
            err = e;
          }
          if (!err || err.code === "23505") {
            await db.incidents.put({ ...currentInc, syncedAtUtc: now });
            result.pushed += 1;
          } else {
            result.errors.push(`incidents: ${err.message || String(err)}`);
          }
        }
      });
    } else {
      // H5: Upload queued offline incident photos before pushing incident rows; preserve local photoDataUrl until upload succeeds.
      const pendingIncidents = await db.incidents.toArray();
      for (const inc of pendingIncidents) {
        if (inc.photoDataUrl && !inc.photoPath) {
          const uploadedPath = await uploadIncidentPhoto(inc.photoDataUrl, inc.incidentId);
          if (uploadedPath) {
            await db.incidents.put({
              ...inc,
              photoPath: uploadedPath,
              photoUrl: uploadedPath,
              updatedAt: nowIso(),
              syncedAtUtc: undefined,
            });
          }
        }
      }
      await table({ table: "incidents", local: db.incidents, key: "incidentId", write: FIELD_STAFF,
        localWins: (i: any, row: any) => later(i.updatedAt ?? i.createdAt, row.updated_at),
        toRow: (i) => map.incidentToRow(i, companyId, ctx!.userId),
        fromRow: (row, old) =>
          old && later(old.updatedAt ?? old.createdAt, row.updated_at) ? old : map.incidentFromRow(row, old) });
    }
    // H4: armoury_logs is append-only — insert new return/status log rows rather than updating existing rows.
    await step("armoury_logs", async () => {
      const remoteRows = await fetchAll("armoury_logs", "company_id", companyId);
      const remoteIds = new Set(remoteRows.map((r) => r.id));
      const localLogs = await db.armouryLogs.toArray();
      const sent = new Set<string>();
      const now = nowIso();

      if (FIELD_STAFF.includes(role)) {
        const newLogs = localLogs.filter((a) => !remoteIds.has(a.id));
        const tableApi = supabase!.from("armoury_logs") as any;
        for (const log of newLogs) {
          const payload = map.armouryToRow(log, companyId);
          let err: any = null;
          try {
            if (typeof tableApi.insert === "function") {
              err = (await tableApi.insert(payload))?.error ?? null;
            } else {
              err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
            }
          } catch (e) {
            err = e;
          }
          if (!err || err.code === "23505") {
            sent.add(log.id);
            await db.armouryLogs.put({ ...log, syncedAtUtc: now } as any);
            result.pushed += 1;
          } else {
            result.errors.push(`armoury_logs: ${err.message || String(err)}`);
          }
        }
      }

      const mine = new Map(localLogs.map((a) => [a.id, a]));
      for (const row of remoteRows) {
        if (sent.has(row.id)) continue;
        const old = mine.get(row.id) as any;
        // H5: Never overwrite local Dexie rows with unsent edits.
        if (old && !old.syncedAtUtc) continue;
        await db.armouryLogs.put({ ...map.armouryFromRow(row, old), syncedAtUtc: now } as any);
        result.pulled += 1;
      }
    });
    // Migrate legacy local pay-* IDs to valid UUID v4 before uploading pay_statements.
    for (const p of await db.payStatements.toArray()) {
      if (p.id.startsWith("pay-")) {
        await db.payStatements.delete(p.id);
        await db.payStatements.put({ ...p, id: createId(), updatedAt: p.updatedAt ?? nowIso(), syncedAtUtc: undefined });
      }
    }
    // H1/H4: GUARD accounts acknowledge pay_statements strictly online via RPC (no direct table update fallback).
    if (role === "GUARD") {
      await step("pay_statements pull (GUARD)", async () => {
        const remoteRows = await fetchAll("pay_statements", "company_id", companyId);
        const localPays = await db.payStatements.toArray();
        const now = nowIso();
        const mine = new Map(localPays.map((p) => [p.id, p]));
        for (const row of remoteRows) {
          const old = mine.get(row.id);
          const mapped = map.payFromRow(row, old);
          // If the server has acknowledged_at_utc = null, reset any unconfirmed local acknowledgedAtUtc so states match.
          if (row.acknowledged_at_utc == null) {
            mapped.acknowledgedAtUtc = undefined;
          }
          await db.payStatements.put({ ...mapped, syncedAtUtc: now });
          result.pulled += 1;
        }
      });
    } else {
      await table({ table: "pay_statements", local: db.payStatements, write: PAY_WRITERS,
        localWins: (p, row) => {
          if (p.updatedAt && later(p.updatedAt, row.updated_at)) return true;
          return !!p.acknowledgedAtUtc && !row.acknowledged_at_utc && (!row.updated_at || !later(row.updated_at, p.acknowledgedAtUtc));
        },
        toRow: (p) => map.payToRow(p, companyId), fromRow: map.payFromRow });
    }
    await table({ table: "leave_requests", local: db.leaveRequests, write: LEAVE_WRITERS,
      localWins: (l, row) => l.status !== "PENDING" && row.status === "PENDING",
      toRow: (l) => map.leaveToRow(l, companyId),
      fromRow: (row, old) =>
        row.status !== "PENDING" ? map.leaveFromRow(row, old) : old && old.status !== "PENDING" ? old : map.leaveFromRow(row, old) });
    await step("client_tickets", () => syncTickets(companyId, role, null, result));

    // V5.0.0: GUARD inserts unsigned-out visitors via .insert(), and updates signed-out visitors via .update().
    await step("visitor_logs", async () => {
      if (role === "GUARD") {
        const unsyncedVisitors = (await db.visitorLogs.toArray()).filter((v: any) => !v.syncedAtUtc);
        const now = nowIso();
        const tableApi = supabase!.from("visitor_logs") as any;
        for (const v of unsyncedVisitors) {
          // V5.4.0: Call supabase.rpc('sign_out_visitor', { p_visitor_id, p_signed_out_utc }) when syncing signed-out visitors
          let err: any = null;
          const isSignedOut = v.timeOutUtc != null;
          try {
            if (isSignedOut) {
              // This is a sign-out event - use the RPC
              const { data, error } = await supabase!.rpc("sign_out_visitor", {
                p_visitor_id: v.id,
                p_signed_out_utc: v.timeOutUtc!,
              });
              err = error;
              if (!err && data?.ok !== true) {
                err = new Error("sign_out_visitor RPC returned ok=" + String(data?.ok));
              }
            } else {
              const payload = map.visitorLogToRow(v, companyId, ctx!.userId);
              if (isSignedOut && typeof tableApi.update === "function") {
                const updateRes = await tableApi
                  .update({
                    signed_out_utc: payload.signed_out_utc,
                    updated_at: payload.updated_at,
                  })
                  .eq("id", v.id)
                  .eq("company_id", companyId);
                err = updateRes?.error ?? null;
              } else if (typeof tableApi.insert === "function") {
                err = (await tableApi.insert(payload))?.error ?? null;
              } else {
                err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
              }
            }
          } catch (e) {
            err = e;
          }
          if (!err || err.code === "23505") {
            await db.visitorLogs.put({ ...v, syncedAtUtc: now } as any);
            result.pushed += 1;
          } else {
            result.errors.push(`visitor_logs: ${err.message || String(err)}`);
          }
        }
        const remoteRows = await fetchAll("visitor_logs", "company_id", companyId);
        const mine = new Map((await db.visitorLogs.toArray()).map((v) => [v.id, v]));
        for (const row of remoteRows) {
          const old = mine.get(row.id) as any;
          if (old && !old.syncedAtUtc) continue;
          await db.visitorLogs.put({ ...map.visitorLogFromRow(row, old), syncedAtUtc: now } as any);
          result.pulled += 1;
        }
      } else {
        await syncTable({
          table: "visitor_logs",
          local: db.visitorLogs,
          write: FIELD_STAFF,
          localWins: (v: any, row: any) =>
            later(v.updatedAt ?? v.timeOutUtc ?? v.timeInUtc, row.updated_at ?? row.signed_out_utc ?? row.signed_in_utc),
          toRow: (v) => map.visitorLogToRow(v, companyId, ctx!.userId),
          fromRow: map.visitorLogFromRow,
        }, companyId, role, result, lastPullAt);
      }
    });

    // Guard clock-in sync from rosterAssignments (Blocker #5).
    // V5.4.0: Call supabase.rpc('record_guard_clock_in', { p_assignment_id, p_clock_in_utc })
    // when syncing guard clock-ins from rosterAssignments.
    if (role === "GUARD") {
      const rosterAssignments = await db.rosterAssignments.toArray();
      const now = nowIso();
      for (const a of rosterAssignments) {
        if (a.status === "CLOCKED_IN" && !a.clockInUtc) {
          try {
            const { data, error } = await supabase!.rpc("record_guard_clock_in", {
              p_assignment_id: a.id,
              p_clock_in_utc: now,
            });
            if (!error && data?.ok === true) {
              await db.rosterAssignments.update(a.id, { clockInUtc: now } as any);
              result.pushed += 1;
            }
          } catch (e) {
            // Best-effort: keep going; clock-in failure is non-fatal.
          }
        }
      }
    }

    // H4, M6: Sync audit_logs (GUARD uses plain .insert()) and surface errors clearly.
    await step("audit_logs", async () => {
      const localAudits = listAuditEvents();
      const unsyncedAudits = localAudits.filter((e) => e.syncedAtUtc == null || e.syncedAtUtc === "");
      if (unsyncedAudits.length === 0) return;
      if (!FIELD_STAFF.includes(role) && role !== "GUARD") return;
      const now = nowIso();
      const actorCtx = { actorId: ctx?.userId ?? null, actorName: ctx?.email ?? null, actorRole: role };
      const failed = new Map<string, string>();
      if (role === "GUARD") {
        const tableApi = supabase!.from("audit_logs") as any;
        for (const e of unsyncedAudits) {
          const payload = map.auditLogToRow(e, companyId, actorCtx);
          let err: any = null;
          try {
            if (typeof tableApi.insert === "function") {
              err = (await tableApi.insert(payload))?.error ?? null;
            } else {
              err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
            }
          } catch (ex) {
            err = ex;
          }
          if (err && err.code !== "23505") {
            failed.set(e.id, err.message || String(err));
          }
        }
      } else {
        const upsertFailed = await upsertRows(
          "audit_logs",
          unsyncedAudits.map((e) => map.auditLogToRow(e, companyId, actorCtx)),
          { onConflict: "id", ignoreDuplicates: true },
        );
        upsertFailed.forEach((msg, id) => failed.set(id, msg));
      }
      if (typeof localStorage !== "undefined") {
        const updated = localAudits.map((e) =>
          unsyncedAudits.some((u) => u.id === e.id) && !failed.has(e.id)
            ? { ...e, syncedAtUtc: now }
            : e,
        );
        localStorage.setItem("askaripulse:auditEvents", JSON.stringify(updated));
      }
      result.pushed += unsyncedAudits.length - failed.size;
      if (failed.size > 0) {
        result.errors.push(`audit_logs: ${failed.size} not uploaded (${[...failed.values()][0]})`);
      }
    });

    // V4.7.0 Pass B: Push supervisor-approved published_client_events & client_notifications from staff devices.
    if (FIELD_STAFF.includes(role)) {
      await step("published_client_events", async () => {
        const localEvents = await db.publishedClientEvents.toArray();
        const sitesById = new Map((await db.sites.toArray()).map((s) => [s.id, s]));
        const outgoing: Record<string, any>[] = [];
        const sentIds: Array<{ id: string; item: any }> = [];
        const now = nowIso();
        for (const ev of localEvents) {
          if (ev.syncedAtUtc) continue;
          const validClientId = map.uuidOrNull(ev.clientId);
          if (!validClientId) continue;
          let eventId = ev.id;
          let currentEv = ev;
          if (!map.uuidOrNull(eventId)) {
            const newId = createId();
            await db.publishedClientEvents.delete(ev.id);
            currentEv = { ...ev, id: newId };
            await db.publishedClientEvents.put(currentEv);
            eventId = newId;
          }
          outgoing.push({
            id: eventId,
            company_id: companyId,
            client_id: validClientId,
            source_event_id: eventId,
            site_name: sitesById.get(ev.siteId)?.name ?? ev.siteId,
            occurred_at_utc: ev.timestampUtc,
            event_kind: ev.status,
            verification_status: ev.verificationStatus ?? "UNVERIFIED",
            client_summary: ev.notes,
            action_taken: ev.inspectionSummary ?? null,
            approved_by: ctx!.userId,
          });
          sentIds.push({ id: eventId, item: currentEv });
        }
        if (outgoing.length > 0) {
          const failed = await upsertRows("published_client_events", outgoing, {
            onConflict: "id",
            ignoreDuplicates: true,
          });
          for (const entry of sentIds) {
            if (!failed.has(entry.id)) {
              await db.publishedClientEvents.put({ ...entry.item, syncedAtUtc: now });
            }
          }
          result.pushed += outgoing.length - failed.size;
          if (failed.size) result.errors.push(`published_client_events: ${[...failed.values()][0]}`);
        }
      });

      await step("client_notifications", async () => {
        const localNotifs = await db.clientNotifications.toArray();
        const outgoing: Record<string, any>[] = [];
        const sentIds: Array<{ id: string; item: any }> = [];
        const now = nowIso();
        for (const n of localNotifs) {
          if (n.syncedAtUtc) continue;
          const validClientId = map.uuidOrNull(n.clientId);
          if (!validClientId) continue;
          let notifId = n.id;
          let currentN = n;
          if (!map.uuidOrNull(notifId)) {
            const newId = createId();
            await db.clientNotifications.delete(n.id);
            currentN = { ...n, id: newId };
            await db.clientNotifications.put(currentN);
            notifId = newId;
          }
          outgoing.push({
            id: notifId,
            company_id: companyId,
            client_id: validClientId,
            category: "NOTICE",
            title: n.title,
            body: n.message,
            requires_ack: true,
            read_at: n.status === "READ" ? n.acknowledgedAtUtc ?? now : null,
            acknowledged_at: n.acknowledgedAtUtc ?? null,
            created_at: n.createdAtUtc,
          });
          sentIds.push({ id: notifId, item: currentN });
        }
        if (outgoing.length > 0) {
          // M7: ignoreDuplicates prevents re-uploads from overwriting client read/ack timestamps.
          const failed = await upsertRows("client_notifications", outgoing, {
            onConflict: "id",
            ignoreDuplicates: true,
          });
          for (const entry of sentIds) {
            if (!failed.has(entry.id)) {
              await db.clientNotifications.put({ ...entry.item, syncedAtUtc: now });
            }
          }
          result.pushed += outgoing.length - failed.size;
          if (failed.size) result.errors.push(`client_notifications: ${[...failed.values()][0]}`);
        }
      });
    }

    // The company record is read-only here: routine sync must never write it.
    await step("companies", async () => {
      let data: any[] | null = null;
      const fullRes = await supabase!
        .from("companies")
        .select("duty_officer_phone, command_center_phone_2, command_center_phone_3, client_desk_phone")
        .eq("id", companyId)
        .range(0, 0);
      if (!fullRes.error) {
        data = fullRes.data;
      } else {
        // Fallback for older schemas without backup command center columns.
        const fallback = await supabase!
          .from("companies")
          .select("duty_officer_phone")
          .eq("id", companyId)
          .range(0, 0);
        if (fallback.error) throw fallback.error;
        data = fallback.data;
      }
      const row = data?.[0];
      if (row) {
        const cc = map.companyCommandCenterFromRow(row);
        if (cc.dutyOfficerPhone) setOpsManagerPhone(cc.dutyOfficerPhone);
        if (typeof (row as { client_desk_phone?: string }).client_desk_phone === "string") {
          setClientDeskPhone((row as { client_desk_phone: string }).client_desk_phone);
        }
        if (typeof localStorage !== "undefined") {
          if (cc.commandCenterPhone2) localStorage.setItem("zamu_command_center_phone_2", cc.commandCenterPhone2.trim().replace(/\s+/g, ""));
          if (cc.commandCenterPhone3) localStorage.setItem("zamu_command_center_phone_3", cc.commandCenterPhone3.trim().replace(/\s+/g, ""));
          if (cc.dutyOfficerPhone) localStorage.setItem("zamu_cached_duty_phone", cc.dutyOfficerPhone.trim().replace(/\s+/g, ""));
        }
      }
    });

    // V4.6.1: Bidirectional sync for regions & zones manager routing contacts (non-fatal if remote columns not yet added).
    try {
      await syncTable({
        table: "regions",
        local: db.regions,
        write: PAY_WRITERS,
        localWins: (item: any, row: any) => later(item.updatedAt, row.updated_at),
        toRow: (reg) => map.regionToRow(reg, companyId),
        fromRow: map.regionFromRow,
      }, companyId, role, result, lastPullAt);
    } catch {
      // Non-fatal: regions manager columns may not exist in older schemas.
    }

    try {
      await syncTable({
        table: "zones",
        local: db.zones,
        write: PAY_WRITERS,
        localWins: (item: any, row: any) => later(item.updatedAt, row.updated_at),
        toRow: (z) => map.zoneToRow(z, companyId),
        fromRow: map.zoneFromRow,
      }, companyId, role, result, lastPullAt);
    } catch {
      // Non-fatal: zones manager columns may not exist in older schemas.
    }

    // V4.2.0: Sync extra_guard_requests and guard_commendations (non-fatal if tables are not in remote schema).
    try {
      const now = nowIso();
      const [localExtraGuards, localCommendations] = await Promise.all([
        listExtraGuardRequests(),
        listGuardCommendations(),
      ]);

      if (localExtraGuards.length) {
        const sitesById = new Map((await db.sites.toArray()).map((s) => [s.id, s]));
        const { error } = await supabase!
          .from("extra_guard_requests")
          .upsert(
            localExtraGuards.map((e) => {
              const site = sitesById.get(e.siteId);
              return map.extraGuardRequestToRow(e, companyId, {
                clientName: site?.clientName,
                siteName: site?.name,
              });
            }),
            { onConflict: "id" },
          );
        if (!error) {
          for (const e of localExtraGuards) {
            await db.extraGuardRequests.update(e.id, { syncedAtUtc: now });
          }
          result.pushed += localExtraGuards.length;
        }
      }

      if (localCommendations.length) {
        const guardsById = new Map((await db.guards.toArray()).map((g) => [g.id, g]));
        const sitesList = await db.sites.toArray();
        const { error } = await supabase!
          .from("guard_commendations")
          .upsert(
            localCommendations.map((c) => {
              const guard = guardsById.get(c.guardId);
              const clientSite = sitesList.find((s) => s.clientId === c.clientId) ?? sitesList[0];
              return {
                id: c.id,
                client_id: c.clientId,
                company_id: companyId,
                guard_id: c.guardId,
                guard_name: guard?.name ?? "Guard",
                site_name: clientSite?.name ?? "Site",
                rating: c.rating,
                badge_tag: c.badgeTag,
                comment: c.comment,
                created_at_utc: c.createdAtUtc,
              };
            }),
            { onConflict: "id" },
          );
        if (!error) {
          for (const c of localCommendations) {
            await db.guardCommendations.update(c.id, { syncedAtUtc: now });
          }
          result.pushed += localCommendations.length;
        }
      }

      const { data: remoteExtraGuards, error: egError } = await supabase!
        .from("extra_guard_requests")
        .select("*")
        .eq("company_id", companyId)
        .range(0, 499);
      if (!egError && remoteExtraGuards) {
        for (const row of remoteExtraGuards) {
          const localRow = await db.extraGuardRequests.get(row.id);
          if (localRow && !localRow.syncedAtUtc) continue;
          await db.extraGuardRequests.put(map.extraGuardRequestFromRow(row, now));
          result.pulled += 1;
        }
      }

      const { data: remoteCommendations, error: commError } = await supabase!
        .from("guard_commendations")
        .select("*")
        .eq("company_id", companyId)
        .range(0, 499);
      if (!commError && remoteCommendations) {
        for (const row of remoteCommendations) {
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
        result.pulled += remoteCommendations.length;
      }
    } catch {
      // Non-fatal: V4.2.0 tables may not exist in older schemas.
    }

    // V4.3.0: Bidirectional sync for public.occurrence_book_entries (append-only, non-fatal if table not yet created).
    try {
      const now = nowIso();
      const unsyncedOb = (await listObEntries()).filter((e) => e.syncedAtUtc == null);
      if (unsyncedOb.length > 0) {
        const failed = await upsertRows(
          "occurrence_book_entries",
          unsyncedOb.map((e) => map.obEntryToRow(e, companyId)),
          { onConflict: "id", ignoreDuplicates: true },
        );
        for (const e of unsyncedOb) {
          if (!failed.has(e.id)) {
            await db.occurrenceBookEntries.update(e.id, { syncedAtUtc: now });
            result.pushed += 1;
          }
        }
      }

      const remoteOb = await fetchAll("occurrence_book_entries", "company_id", companyId);
      for (const row of remoteOb) {
        if (await db.occurrenceBookEntries.get(row.id)) continue;
        await db.occurrenceBookEntries.put(map.obEntryFromRow(row, now));
        result.pulled += 1;
      }
    } catch {
      // Non-fatal: occurrence_book_entries table may not exist in older schemas.
    }

    // V4.4.0: Bidirectional sync for public.facility_checks (non-fatal if table not yet created).
    try {
      const now = nowIso();
      const unsyncedChecks = (await listFacilityChecks()).filter((c) => c.syncedAtUtc == null);
      if (unsyncedChecks.length > 0) {
        if (role === "GUARD") {
          // H5: GUARD uploads use plain .insert() (23505 duplicate = synced) and enforce published_to_client: false.
          const tableApi = supabase!.from("facility_checks") as any;
          for (const c of unsyncedChecks) {
            const payload = { ...map.facilityCheckToRow(c, companyId), published_to_client: false };
            let err: any = null;
            try {
              if (typeof tableApi.insert === "function") {
                err = (await tableApi.insert(payload))?.error ?? null;
              } else {
                err = (await tableApi.upsert([payload], { onConflict: "id", ignoreDuplicates: true }))?.error ?? null;
              }
            } catch (e) {
              err = e;
            }
            if (!err || err.code === "23505") {
              await db.facilityChecks.update(c.id, { syncedAtUtc: now, publishedToClient: false });
              result.pushed += 1;
            } else {
              result.errors.push(`facility_checks: ${err.message || String(err)}`);
            }
          }
        } else {
          const failed = await upsertRows(
            "facility_checks",
            unsyncedChecks.map((c) => map.facilityCheckToRow(c, companyId)),
            { onConflict: "id" },
          );
          for (const c of unsyncedChecks) {
            if (!failed.has(c.id)) {
              await db.facilityChecks.update(c.id, { syncedAtUtc: now });
              result.pushed += 1;
            }
          }
        }
      }

      const remoteChecks = await fetchAll("facility_checks", "company_id", companyId);
      for (const row of remoteChecks) {
        const existing = await db.facilityChecks.get(row.id);
        if (existing && existing.syncedAtUtc == null) continue;
        await db.facilityChecks.put(map.facilityCheckFromRow(row, now));
        result.pulled += 1;
      }
    } catch {
      // Non-fatal: facility_checks table may not exist in older schemas.
    }

    // V4.6.0: Bidirectional sync for public.rapid_response_dispatches (non-fatal if table not yet created).
    try {
      const now = nowIso();
      const localDispatches = await db.rapidResponseDispatches.toArray();
      const unsyncedDispatches = localDispatches.filter((d) => d.syncedAtUtc == null);
      if (unsyncedDispatches.length > 0) {
        const failed = await upsertRows(
          "rapid_response_dispatches",
          unsyncedDispatches.map((d) => map.toRemoteRapidResponse(d, companyId)),
          { onConflict: "id" },
        );
        for (const d of unsyncedDispatches) {
          if (!failed.has(d.id)) {
            await db.rapidResponseDispatches.update(d.id, { syncedAtUtc: now });
            result.pushed += 1;
          }
        }
      }

      const remoteDispatches = await fetchAll("rapid_response_dispatches", "company_id", companyId);
      for (const row of remoteDispatches) {
        const existing = await db.rapidResponseDispatches.get(row.id);
        if (existing && !existing.syncedAtUtc) {
          continue;
        }
        await db.rapidResponseDispatches.put(map.fromRemoteRapidResponse(row, now));
        result.pulled += 1;
      }
    } catch {
      // Non-fatal: rapid_response_dispatches table may not exist in older schemas.
    }

    // V4.6.0: Bidirectional sync for public.k9_units (non-fatal if table not yet created).
    try {
      const now = nowIso();
      const localK9 = await db.k9Units.toArray();
      const unsyncedK9 = localK9.filter((k) => k.syncedAtUtc == null);
      if (unsyncedK9.length > 0) {
        const failed = await upsertRows(
          "k9_units",
          unsyncedK9.map((k) => map.toRemoteK9Unit(k, companyId)),
          { onConflict: "id" },
        );
        for (const k of unsyncedK9) {
          if (!failed.has(k.id)) {
            await db.k9Units.update(k.id, { syncedAtUtc: now });
            result.pushed += 1;
          }
        }
      }

      const remoteK9 = await fetchAll("k9_units", "company_id", companyId);
      for (const row of remoteK9) {
        const existing = await db.k9Units.get(row.id);
        if (existing && !existing.syncedAtUtc) {
          continue;
        }
        await db.k9Units.put(map.fromRemoteK9Unit(row, now));
        result.pulled += 1;
      }
    } catch {
      // Non-fatal: k9_units table may not exist in older schemas.
    }
  }

  // C2: Download company_subscriptions during syncAll() so subscription enforcement stays live.
  try {
    const { data: subRows, error: subErr } = await supabase!
      .from("company_subscriptions")
      .select("*")
      .eq("company_id", companyId)
      .range(0, 9);
    if (!subErr && subRows && subRows.length > 0) {
      for (const row of subRows) {
        await db.companySubscriptions.put(map.subscriptionFromRow(row, companyId));
        result.pulled += 1;
      }
    }
  } catch {
    // Non-fatal: company_subscriptions table may not exist in older schemas.
  }

  // V4.2.0 / M4: Update lastVerifiedServerUtc only with a real server timestamp.
  // Never overwrite it with local device time if get_server_time fails.
  if (typeof supabase!.rpc === "function") {
    try {
      const { data: timeData, error: timeError } = await supabase!.rpc("get_server_time");
      if (!timeError && timeData) {
        await writeMeta(DB_SERVER_TIME_KEY, String(timeData));
      } else if (timeError) {
        result.errors.push(`get_server_time: ${timeError.message || String(timeError)}`);
      }
    } catch (e: any) {
      result.errors.push(`get_server_time: ${e?.message ?? e}`);
    }
  }

  if (!result.errors.length) await writeMeta(DB_SYNC_KEY, nowIso());
  else console.warn("Sync finished with problems:", result.errors);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("zamu:sync-complete"));
  }
  return result;
}

/** Full two-way sync. Calls made while one is running wait, then run again. */
export function syncAll(_options?: { silent?: boolean }): Promise<SyncAllResult> {
  const next = queue.then(async () => {
    syncing = true;
    try {
      return await runSync();
    } finally {
      syncing = false;
    }
  });
  queue = next.catch(() => {});
  return next;
}

export async function syncNow(): Promise<{ pushed: number }> {
  const result = await syncAll();
  return { pushed: result.patrolEvents };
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
