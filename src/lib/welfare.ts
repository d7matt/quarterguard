/**
 * Welfare ("are you awake?") checks. They have their own queue so that a missed
 * check is never counted as a site visit. They travel through patrol_events.
 *
 * V4.9.0 Pass 2:
 * - Persists `lastWelfareAnswerUtc` in both Dexie (`db.meta`) and `localStorage`
 *   so answering "I am awake" suppresses prompts for a real 90-minute interval.
 * - Schedules native `@capacitor/local-notifications` prompts at 23:30, 01:00,
 *   02:30, and 04:00 when running on Android/iOS.
 */
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { getDatabase } from "../storage/db";
import { supabase } from "./supabase";
import { syncNow, upsertRows } from "../storage/cloudSync";
import { getAuthContext } from "./auth";
import { getDeviceId } from "./deviceId";
import { createId, nowIso } from "./id";
import { sha256Hex } from "./hash";
import { uuidOrNull } from "../storage/cloudMapping";
import { getKampalaHour } from "./time";

export type WelfareStatus = "AWAKE_CHECK_MISSED" | "AWAKE_CONFIRMED";
/** sent: the server accepted it. saved: queued on this phone. no-site: cannot be uploaded. */
export type WelfareDelivery = "sent" | "saved" | "no-site";

export interface WelfareEvent {
  id: string;
  status: WelfareStatus;
  guardId: string;
  siteId: string | null;
  occurredAtUtc: string;
  syncedAtUtc: string | null;
  companyId: string | null;
}

/** Real 90-minute suppression interval after answering "I am awake". */
export const WELFARE_SUPPRESS_MS = 90 * 60 * 1000;

/** Night welfare check schedule (local device / Kampala time). */
export const WELFARE_SCHEDULE_TIMES: ReadonlyArray<{ id: number; hour: number; minute: number; label: string }> = [
  { id: 2330, hour: 23, minute: 30, label: "23:30" },
  { id: 100, hour: 1, minute: 0, label: "01:00" },
  { id: 230, hour: 2, minute: 30, label: "02:30" },
  { id: 400, hour: 4, minute: 0, label: "04:00" },
];

const OUT = "welfare-out:";
const IN = "welfare-in:";
const LAST_ANSWER_META_PREFIX = "welfare-last-answer:";
const LAST_ANSWER_LS_PREFIX = "zamu_last_welfare_answer:";

export async function getLastWelfareAnswerUtc(guardId: string): Promise<string | null> {
  if (!guardId) return null;
  try {
    if (typeof localStorage !== "undefined") {
      const fromLs = localStorage.getItem(LAST_ANSWER_LS_PREFIX + guardId);
      if (fromLs) return fromLs;
    }
  } catch {
    // ignore storage errors
  }
  try {
    const db = await getDatabase();
    const row = await db.meta.get(LAST_ANSWER_META_PREFIX + guardId);
    if (row?.value) {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(LAST_ANSWER_LS_PREFIX + guardId, row.value);
        }
      } catch {}
      return row.value;
    }
  } catch {
    // ignore db errors
  }
  return null;
}

export async function setLastWelfareAnswerUtc(guardId: string, isoUtc: string = nowIso()): Promise<void> {
  if (!guardId) return;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LAST_ANSWER_LS_PREFIX + guardId, isoUtc);
    }
  } catch {
    // ignore storage errors
  }
  try {
    const db = await getDatabase();
    await db.meta.put({ key: LAST_ANSWER_META_PREFIX + guardId, value: isoUtc, updatedAt: isoUtc });
  } catch {
    // ignore db errors
  }
}

/** True when current Africa/Kampala time is inside the night welfare window (23:00–04:30). */
export function isWithinNightWelfareWindow(now: Date = new Date()): boolean {
  const hour = getKampalaHour(now);
  const minute = now.getUTCMinutes();
  return hour === 23 || hour < 4 || (hour === 4 && minute <= 30);
}

/**
 * Returns true if the guard should be prompted for an awake check right now:
 * inside the 23:00–04:30 Kampala window AND at least 90 minutes have passed
 * since their last persisted `lastWelfareAnswerUtc`.
 */
export function shouldPromptWelfareCheck(now: Date, lastAnswerUtc: string | null): boolean {
  if (!isWithinNightWelfareWindow(now)) return false;
  if (!lastAnswerUtc) return true;
  const lastMs = new Date(lastAnswerUtc).getTime();
  if (Number.isNaN(lastMs)) return true;
  return now.getTime() - lastMs >= WELFARE_SUPPRESS_MS;
}

/**
 * Schedules repeating native local notifications at 23:30, 01:00, 02:30, and 04:00.
 * Gracefully no-ops on web browsers or if notification permission is denied.
 */
export async function scheduleNightWelfareNotifications(guardName?: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== "granted") return false;

    await LocalNotifications.cancel({
      notifications: WELFARE_SCHEDULE_TIMES.map((s) => ({ id: s.id })),
    });

    await LocalNotifications.schedule({
      notifications: WELFARE_SCHEDULE_TIMES.map((slot) => ({
        id: slot.id,
        title: "Night Welfare Check — Are You Awake?",
        body: guardName
          ? `${guardName}, please open Zamu and confirm you are awake and alert (${slot.label}).`
          : `Please open Zamu and confirm you are awake and alert (${slot.label}).`,
        schedule: {
          on: { hour: slot.hour, minute: slot.minute },
          repeats: true,
        },
      })),
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelNightWelfareNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.cancel({
      notifications: WELFARE_SCHEDULE_TIMES.map((s) => ({ id: s.id })),
    });
  } catch {
    // non-fatal
  }
}

async function read(prefix: string): Promise<WelfareEvent[]> {
  const db = await getDatabase();
  const rows = await db.meta.filter((r) => r.key.startsWith(prefix)).toArray();
  return rows.map((r) => JSON.parse(r.value) as WelfareEvent);
}

async function write(prefix: string, event: WelfareEvent): Promise<void> {
  const db = await getDatabase();
  await db.meta.put({ key: prefix + event.id, value: JSON.stringify(event), updatedAt: nowIso() });
}

export const isWelfareRow = (row: { kind?: string; status?: string }) =>
  row.kind === "DUTY_LOG" && String(row.status).startsWith("AWAKE_");

export async function recordWelfareEvent(
  status: WelfareStatus,
  guardId: string,
  assignedSiteId: string | null,
): Promise<WelfareDelivery> {
  const db = await getDatabase();
  let siteId = assignedSiteId;
  if (!siteId) {
    const logs = await db.logs.where("guardId").equals(guardId).toArray();
    siteId = logs.sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc))[0]?.siteId ?? null;
  }
  const occurredAtUtc = nowIso();
  if (status === "AWAKE_CONFIRMED") {
    await setLastWelfareAnswerUtc(guardId, occurredAtUtc);
  }
  const event: WelfareEvent = {
    id: createId(),
    status,
    guardId,
    siteId,
    occurredAtUtc,
    syncedAtUtc: null,
    companyId: getAuthContext()?.membership?.companyId ?? null,
  };
  await write(OUT, event);
  if (!siteId) return "no-site";
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    try {
      await syncNow();
    } catch {
      // Stays queued; the check below reports it honestly.
    }
  }
  const saved = (await read(OUT)).find((e) => e.id === event.id);
  return saved?.syncedAtUtc ? "sent" : "saved";
}

/** Called by the sync engine after sites have been uploaded. */
export async function pushWelfareEvents(companyId: string): Promise<number> {
  const m = getAuthContext()?.membership;
  const waiting = (await read(OUT)).filter(
    (e) => !e.syncedAtUtc && e.siteId && (!e.companyId || e.companyId === companyId),
  );
  if (!m || !waiting.length) return 0;
  const rows = await Promise.all(waiting.map(async (e) => ({
    event_id: e.id,
    company_id: companyId,
    region_id: m.regionId,
    zone_id: m.zoneId,
    client_id: null,
    site_id: e.siteId,
    device_id: `${getDeviceId()}:welfare`,
    sequence_number: Math.floor(new Date(e.occurredAtUtc).getTime() / 1000),
    prev_event_hash: "",
    event_hash: await sha256Hex(`${e.id}|${e.status}|${e.guardId}|${e.occurredAtUtc}`),
    kind: "DUTY_LOG",
    scanned_by_id: e.guardId,
    guard_on_post_id: uuidOrNull(e.guardId),
    device_timestamp_utc: e.occurredAtUtc,
    device_upload_utc: new Date().toISOString(),
    fraud_flags: [],
    verification_status: "UNVERIFIED",
    source: "MANUAL_SITE",
    status: e.status,
  })));
  let pushed = 0;
  if (m.role === "GUARD" && supabase) {
    const tableApi = supabase.from("patrol_events") as any;
    for (let i = 0; i < waiting.length; i += 1) {
      const e = waiting[i];
      const row = rows[i];
      let err: any = null;
      try {
        if (typeof tableApi.insert === "function") {
          err = (await tableApi.insert(row))?.error ?? null;
        } else {
          err = (await tableApi.upsert([row], { onConflict: "event_id", ignoreDuplicates: true }))?.error ?? null;
        }
      } catch (ex) {
        err = ex;
      }
      if (!err || err.code === "23505") {
        await write(OUT, { ...e, syncedAtUtc: nowIso() });
        pushed += 1;
      }
    }
    return pushed;
  }

  const failed = await upsertRows("patrol_events", rows, { onConflict: "event_id", ignoreDuplicates: true });
  for (const e of waiting) {
    if (!failed.has(e.id)) await write(OUT, { ...e, syncedAtUtc: nowIso() });
  }
  return waiting.length - failed.size;
}

export async function saveRemoteWelfare(row: any): Promise<void> {
  await write(IN, {
    id: row.event_id,
    status: row.status,
    guardId: row.scanned_by_id,
    siteId: row.site_id,
    occurredAtUtc: row.device_timestamp_utc,
    syncedAtUtc: row.server_received_utc ?? nowIso(),
    companyId: row.company_id,
  });
}

/** Missed checks from the last 24 hours, from this phone and from others. */
export async function listMissedChecks(): Promise<WelfareEvent[]> {
  const byId = new Map<string, WelfareEvent>();
  for (const e of [...(await read(OUT)), ...(await read(IN))]) byId.set(e.id, e);
  const since = Date.now() - 24 * 60 * 60 * 1000;
  return [...byId.values()]
    .filter((e) => e.status === "AWAKE_CHECK_MISSED" && new Date(e.occurredAtUtc).getTime() > since)
    .sort((a, b) => b.occurredAtUtc.localeCompare(a.occurredAtUtc));
}
