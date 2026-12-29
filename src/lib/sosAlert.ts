/**
 * Automatic Server-Side Hold-to-SOS Alerting helper (QuarterGuard V4.9.9).
 *
 * When a 3-second Hold-to-SOS completes:
 * 1. Capture best available GPS location (non-blocking, <= 3,000ms timeout) with
 *    fallback to site coordinates (or null if unavailable).
 * 2. Write a high-priority local Dexie event (kind: 'SOS', status: 'EMERGENCY_SOS')
 *    and immediately upload to Supabase `patrol_events` when online & authenticated.
 *    If offline or upload fails, leave `syncedAtUtc: undefined` so `syncAll()` uploads it later.
 * 3. When the signed-in role allows dispatch writes, also record a RapidResponseDispatch
 *    (triggerSource: 'SOS_PANIC', status: 'DISPATCHED') in Dexie and push to cloud.
 * 4. Open the SMS / 999 backup channel immediately afterwards and return a clear banner message.
 */

import { getAuthContext, isSupabaseAuthenticated } from "./auth";
import { getDeviceId } from "./deviceId";
import { eventHashOf, genesisHash } from "./hash";
import { createId, nowIso } from "./id";
import { supabase, isCloudConfigured } from "./supabase";
import { getDatabase } from "../storage/db";
import { eventToRow, toRemoteRapidResponse } from "../storage/cloudMapping";
import type { CheckInLog, Guard, RapidResponseDispatch, Site } from "../types/domain";

export const SOS_GPS_TIMEOUT_MS = 3000;
export const SOS_BANNER_UPLOADED = "EMERGENCY SOS SENT TO COMMAND HUB";
export const SOS_BANNER_OFFLINE = "SOS QUEUED OFFLINE — OPENING SMS / 999 BACKUP";

const DISPATCH_ALLOWED_ROLES = new Set([
  "DIRECTOR",
  "REGIONAL_MANAGER",
  "MANAGER",
  "SUPERVISOR",
  "DUTY_OFFICER",
]);

export interface TriggerSosParams {
  site?: Site | null;
  guard?: Guard | null;
  triggeredByRole: string;
  triggeredById: string;
  dutyOfficerPhone?: string | null;
  /** Optional extra CC line appended to the SMS backup body. */
  ccLine?: string;
}

export interface TriggerSosResult {
  eventId: string;
  dispatchId: string | null;
  uploaded: boolean;
  bannerMessage: string;
  backupUrl: string;
  smsBody: string;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  gpsSource: "GPS" | "SITE_FALLBACK" | "NONE";
}

function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

interface CapturedLocation {
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  gpsSource: "GPS" | "SITE_FALLBACK" | "NONE";
}

/**
 * Attempts a fast geolocation lookup capped at 3,000ms.
 * Falls back cleanly to site coordinates (or null) so slow GPS never blocks SOS.
 */
async function captureBestAvailableLocation(site?: Site | null): Promise<CapturedLocation> {
  const fallback = (): CapturedLocation => {
    if (site && typeof site.lat === "number" && typeof site.lng === "number" && (site.lat !== 0 || site.lng !== 0)) {
      return { lat: site.lat, lng: site.lng, accuracyMeters: null, gpsSource: "SITE_FALLBACK" };
    }
    return { lat: null, lng: null, accuracyMeters: null, gpsSource: "NONE" };
  };

  if (typeof navigator === "undefined" || !navigator.geolocation?.getCurrentPosition) {
    return fallback();
  }

  try {
    const pos = await new Promise<GeolocationPosition | null>((resolve) => {
      let settled = false;
      const finish = (value: GeolocationPosition | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };

      const timer = setTimeout(() => finish(null), SOS_GPS_TIMEOUT_MS);

      try {
        navigator.geolocation.getCurrentPosition(
          (position) => finish(position),
          () => finish(null),
          { enableHighAccuracy: true, timeout: SOS_GPS_TIMEOUT_MS, maximumAge: 15000 },
        );
      } catch {
        finish(null);
      }
    });

    if (pos?.coords && typeof pos.coords.latitude === "number" && typeof pos.coords.longitude === "number") {
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyMeters: typeof pos.coords.accuracy === "number" ? pos.coords.accuracy : null,
        gpsSource: "GPS",
      };
    }
  } catch {
    // Fall through to site fallback below.
  }

  return fallback();
}

export function buildSosSmsBody(params: {
  site?: Site | null;
  guard?: Guard | null;
  lat: number | null;
  lng: number | null;
  gpsSource: "GPS" | "SITE_FALLBACK" | "NONE";
  ccLine?: string;
}): string {
  const guardLabel = params.guard
    ? `${params.guard.name} (${params.guard.badgeForceId || "N/A"})`
    : "Guard (Unidentified)";
  const siteLabel = params.site?.name ?? "Unassigned Site";
  let coordLabel = "GPS unavailable — check last site";
  if (params.lat != null && params.lng != null) {
    coordLabel =
      params.gpsSource === "SITE_FALLBACK"
        ? `${params.lat.toFixed(5)}, ${params.lng.toFixed(5)} (site coords)`
        : `${params.lat.toFixed(5)}, ${params.lng.toFixed(5)}`;
  }

  const base = `SOS PANIC! ${guardLabel} at ${siteLabel} needs immediate help. GPS: ${coordLabel}`;
  return params.ccLine ? `${base}\n${params.ccLine}` : base;
}

export async function triggerAutomaticSosAlert(params: TriggerSosParams): Promise<TriggerSosResult> {
  const timestamp = nowIso();
  const eventId = createId();
  const db = await getDatabase();
  const auth = getAuthContext();
  const membership = auth?.membership;
  const companyId = membership?.companyId ?? "comp-demo";
  const deviceId = getDeviceId();

  // 1. Capture best available location (non-blocking, <= 3s timeout).
  const loc = await captureBestAvailableLocation(params.site);

  // 2. Write high-priority local Dexie PatrolEvent row (stored in db.logs for syncAll()).
  const existingLogs = await db.logs.orderBy("sequenceNumber").reverse().toArray();
  const lastLog = existingLogs[0];
  const sequenceNumber = lastLog ? (lastLog.sequenceNumber ?? 0) + 1 : 1;
  const prevEventHash = lastLog?.eventHash
    ? lastLog.eventHash
    : await genesisHash(companyId, deviceId);

  const siteId = params.site?.id ?? "";
  const guardId = params.guard?.id ?? params.triggeredById;

  const eventHash = await eventHashOf([
    eventId,
    "SOS",
    null,
    companyId,
    deviceId,
    sequenceNumber,
    prevEventHash,
    siteId,
    params.site?.revision ?? 1,
    guardId,
    timestamp,
    loc.gpsSource === "GPS" ? timestamp : "",
    1000,
    1,
    loc.lat,
    loc.lng,
    loc.accuracyMeters ?? 10,
    null,
  ]);

  const localLog: CheckInLog = {
    id: eventId,
    siteId,
    guardId,
    timestampUtc: timestamp,
    status: "EMERGENCY_SOS",
    kind: "SOS",
    locationMethod: loc.gpsSource === "GPS" ? "GPS" : "MANUAL",
    gps:
      loc.lat != null && loc.lng != null
        ? {
            lat: loc.lat,
            lng: loc.lng,
            accuracyMeters: loc.accuracyMeters ?? undefined,
            capturedAt: timestamp,
          }
        : undefined,
    notes: "HOLD-TO-SOS PANIC TRIGGERED",
    source: "MANUAL_SITE",
    verificationStatus: "UNVERIFIED",
    fraudFlags: loc.gpsSource === "GPS" ? [] : ["GPS_MISSING"],
    schemaVersion: 1,
    createdAt: timestamp,
    sequenceNumber,
    prevEventHash,
    eventHash,
    syncedAtUtc: undefined,
    retryCount: 0,
    lastSyncError: null,
  };

  await db.logs.add(localLog);

  const canUpload =
    Boolean(supabase) &&
    isCloudConfigured() &&
    isSupabaseAuthenticated() &&
    isBrowserOnline() &&
    Boolean(membership?.companyId);

  let uploaded = false;

  if (canUpload && supabase && membership) {
    const cloudRow = eventToRow(
      {
        id: localLog.id,
        siteId: localLog.siteId,
        deviceId,
        sequenceNumber: localLog.sequenceNumber,
        prevEventHash: localLog.prevEventHash,
        eventHash: localLog.eventHash,
        kind: "SOS",
        guardId: localLog.guardId,
        timestampUtc: localLog.timestampUtc,
        gps: localLog.gps,
        verificationStatus: "UNVERIFIED",
        fraudFlags: localLog.fraudFlags,
        status: "EMERGENCY_SOS",
        notes: localLog.notes,
        source: "MANUAL_SITE",
      },
      {
        companyId: membership.companyId,
        regionId: membership.regionId,
        zoneId: membership.zoneId,
        clientId: membership.clientId,
        deviceId,
      },
    );

    try {
      const { error } = await supabase.from("patrol_events").insert(cloudRow);
      if (!error || error.code === "23505") {
        uploaded = true;
        await db.logs.update(eventId, {
          syncedAtUtc: timestamp,
          retryCount: 0,
          lastSyncError: null,
        } as any);
      } else {
        await db.logs.update(eventId, {
          retryCount: 1,
          lastSyncError: error.message || String(error),
          syncedAtUtc: undefined,
        } as any);
      }
    } catch (err) {
      await db.logs.update(eventId, {
        retryCount: 1,
        lastSyncError: err instanceof Error ? err.message : String(err),
        syncedAtUtc: undefined,
      } as any);
    }
  }

  // 3. Create Rapid Response Dispatch record when staff/supervisor role permits.
  let dispatchId: string | null = null;
  const effectiveRole = membership?.role ?? params.triggeredByRole;
  if (DISPATCH_ALLOWED_ROLES.has(effectiveRole)) {
    dispatchId = createId();
    const dispatch: RapidResponseDispatch = {
      id: dispatchId,
      companyId,
      regionId: params.site?.regionId ?? membership?.regionId ?? undefined,
      zoneId: params.site?.zoneId ?? membership?.zoneId ?? undefined,
      siteId: params.site?.id,
      siteName: params.site?.name ?? "Emergency SOS Alert",
      clientId: params.site?.clientId || undefined,
      triggerSource: "SOS_PANIC",
      vehicleCallsign: "PENDING",
      crewLeaderName: params.guard?.name ?? "Unassigned",
      alarmReceivedUtc: timestamp,
      dispatchedUtc: timestamp,
      targetSlaMinutes: 15,
      status: "DISPATCHED",
      sceneOutcome: "HOLD-TO-SOS PANIC TRIGGERED",
      publishedToClient: false,
      updatedAtUtc: timestamp,
      syncedAtUtc: undefined,
    };

    try {
      await db.rapidResponseDispatches.put(dispatch);
      if (canUpload && supabase && membership) {
        const remoteDispatch = toRemoteRapidResponse(dispatch, membership.companyId);
        const { error } = await supabase.from("rapid_response_dispatches").insert(remoteDispatch);
        if (!error || error.code === "23505") {
          await db.rapidResponseDispatches.update(dispatchId, { syncedAtUtc: timestamp });
        }
      }
    } catch {
      // Non-fatal: dispatch remains queued locally in Dexie if table/network is unavailable.
    }
  }

  // 4. Open SMS / 999 backup channel immediately after cloud dispatch.
  const smsBody = buildSosSmsBody({
    site: params.site,
    guard: params.guard,
    lat: loc.lat,
    lng: loc.lng,
    gpsSource: loc.gpsSource,
    ccLine: params.ccLine,
  });

  const cleanedPhone = (params.dutyOfficerPhone ?? "").trim().replace(/\s+/g, "");
  const backupUrl = cleanedPhone
    ? `sms:${cleanedPhone}?body=${encodeURIComponent(smsBody)}`
    : "tel:999";

  if (typeof window !== "undefined") {
    try {
      window.location.href = backupUrl;
    } catch {
      // Ignore navigation errors in headless/test environments.
    }
  }

  return {
    eventId,
    dispatchId,
    uploaded,
    bannerMessage: uploaded ? SOS_BANNER_UPLOADED : SOS_BANNER_OFFLINE,
    backupUrl,
    smsBody,
    lat: loc.lat,
    lng: loc.lng,
    accuracyMeters: loc.accuracyMeters,
    gpsSource: loc.gpsSource,
  };
}
