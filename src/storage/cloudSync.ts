import { supabase } from "../lib/supabase";
import { getAuthContext, isSupabaseAuthenticated } from "../lib/auth";
import { listLogs, getDatabase } from "./dataService";

export async function pushUnsyncedEvents(): Promise<number> {
  if (!supabase || !isSupabaseAuthenticated()) return 0;
  const ctx = getAuthContext();
  if (!ctx?.membership) return 0;
  const online = typeof navigator !== "undefined" ? navigator.onLine : true;
  if (!online) return 0;

  const logs = await listLogs();
  const unsynced = logs.filter((l: any) => !l.syncedAtUtc);
  if (unsynced.length === 0) return 0;

  const rows = unsynced.map((l: any) => ({
    event_id: l.id,
    company_id: ctx.membership!.companyId,
    region_id: ctx.membership!.regionId,
    zone_id: ctx.membership!.zoneId,
    client_id: ctx.membership!.clientId,
    site_id: l.siteId,
    device_id: l.deviceId ?? "dev-1",
    sequence_number: l.sequenceNumber ?? 0,
    prev_event_hash: l.prevEventHash ?? "",
    event_hash: l.eventHash ?? "",
    kind: l.kind ?? "SCAN",
    scanned_by_id: l.guardId,
    guard_on_post_id: l.guardId,
    device_timestamp_utc: l.timestampUtc,
    lat: l.gps?.lat ?? null,
    lng: l.gps?.lng ?? null,
    accuracy_meters: l.gps?.accuracyMeters ?? null,
    distance_from_site_meters: null,
    verification_status: "VERIFIED",
    fraud_flags: [],
    status: l.status,
    inspection: l.inspection ?? null,
    notes: l.notes ?? "",
    client_safe_summary: l.notes ?? "",
  }));

  const { error } = await supabase.from("patrol_events").upsert(rows, { onConflict: "event_id", ignoreDuplicates: true });
  if (error) throw error;
  const db = await getDatabase();
  const now = new Date().toISOString();
  for (const l of unsynced) {
    await db.logs.update(l.id, { syncedAtUtc: now } as any);
  }
  return unsynced.length;
}

export async function pullUpdates(): Promise<void> {
  if (!supabase || !isSupabaseAuthenticated()) return;
  const ctx = getAuthContext();
  if (!ctx?.membership) return;
  const m = ctx.membership;
  let q = supabase.from("patrol_events").select("*").eq("company_id", m.companyId);
  if (m.regionId) q = q.eq("region_id", m.regionId);
  if (m.zoneId) q = q.eq("zone_id", m.zoneId);
  if (m.clientId) q = q.eq("client_id", m.clientId);
  await q;
}

export async function syncNow(): Promise<{ pushed: number }> {
  const pushed = await pushUnsyncedEvents();
  await pullUpdates();
  return { pushed };
}
