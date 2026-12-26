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
import { listLogs, getDatabase } from "./dataService";
import type { CheckInLog } from "../types/domain";

const DB_SYNC_KEY = "askaripulse:lastSyncUtc";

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
    client_safe_summary: l.notes ?? "",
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
    await pullUpdates();
    return { pushed: result.pushed };
  } finally {
    syncing = false;
  }
}

export async function pullUpdates(): Promise<void> {
  if (!supabase || !isCloudConfigured() || !isSupabaseAuthenticated()) return;
  const ctx = getAuthContext();
  const m = ctx?.membership;
  if (!m) return;
  let q = supabase.from("patrol_events").select("*").eq("company_id", m.companyId);
  if (m.regionId) q = q.eq("region_id", m.regionId);
  if (m.zoneId) q = q.eq("zone_id", m.zoneId);
  if (m.clientId) q = q.eq("client_id", m.clientId);
  await q;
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
