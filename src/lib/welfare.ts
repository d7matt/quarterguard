/**
 * Welfare ("are you awake?") checks. They have their own queue so that a missed
 * check is never counted as a site visit. They travel through patrol_events.
 */
import { getDatabase } from "../storage/db";
import { syncNow, upsertRows } from "../storage/cloudSync";
import { getAuthContext } from "./auth";
import { getDeviceId } from "./deviceId";
import { createId, nowIso } from "./id";
import { sha256Hex } from "./hash";
import { uuidOrNull } from "../storage/cloudMapping";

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

const OUT = "welfare-out:";
const IN = "welfare-in:";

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
  const event: WelfareEvent = {
    id: createId(),
    status,
    guardId,
    siteId,
    occurredAtUtc: nowIso(),
    syncedAtUtc: null,
    companyId: getAuthContext()?.membership?.companyId ?? null,
  };
  await write(OUT, event);
  if (!siteId) return "no-site";
  try {
    await syncNow();
  } catch {
    // Stays queued; the check below reports it honestly.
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
    fraud_flags: [],
    verification_status: "UNVERIFIED",
    status: e.status,
  })));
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
