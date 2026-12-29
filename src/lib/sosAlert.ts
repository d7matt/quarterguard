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

export const SOS_GPS_TIMEOUT_MS = 1000;
export const SOS_CLOUD_TIMEOUT_MS = 5000;
export const SOS_BANNER_UPLOADED = "EMERGENCY SOS SENT TO COMMAND HUB";
export const SOS_BANNER_OFFLINE = "SOS QUEUED OFFLINE — OPENING SMS / 999 BACKUP";
export const SOS_BANNER_SENDING = "SOS SAVED — SENDING TO COMMAND HUB...";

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
  /** Optional callback fired when background cloud upload completes. */
  onCloudResult?: (result: { uploaded: boolean; dispatchId: string | null; bannerMessage: string }) => void;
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
  cloudPromise?: Promise<{ uploaded: boolean; dispatchId: string | null; bannerMessage: string }>;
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
          { enableHighAccuracy: false, timeout: SOS_GPS_TIMEOUT_MS, maximumAge: 60000 },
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

async function withAbortTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`SOS cloud request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function triggerAutomaticSosAlert(params: TriggerSosParams): Promise<TriggerSosResult> {
  const timestamp = nowIso();
  const eventId = createId();
  const db = await getDatabase();
  const auth = getAuthContext();
  const membership = auth?.membership;
  const companyId = membership?.companyId ?? "comp-demo";
  const deviceId = getDeviceId();

  // 1. Capture best available location (cached/site coords immediately, max 1,000ms GPS timeout).
  const loc = await captureBestAvailableLocation(params.site);

  // 2. Write high-priority local Dexie PatrolEvent row (stored in db.logs for syncAll()).
  const existingLogs = await db.logs.orderBy("sequenceNumber").reverse().toArray();
  const lastLog = existingLogs[0];
  const sequenceNumber = lastLog ? (lastLog.sequenceNumber ?? 0) + 1 : 1;
  const prevEventHash = lastLog?.eventHash
    ? lastLog.eventHash
    : await genesisHash(companyId, deviceId);

  const siteId: string | null = params.site?.id ? params.site.id : null;
  const guardId = params.guard?.id ?? params.triggeredById;

  const eventHash = await eventHashOf([
    eventId,
    "SOS",
    null,
    companyId,
    deviceId,
    sequenceNumber,
    prevEventHash,
    siteId ?? "",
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
    siteId: siteId as unknown as string,
    guardId,
    timestampUtc: timestamp,
    deviceUploadUtc: timestamp,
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

  // 3. Open prefilled SMS / 999 backup channel IMMEDIATELY after local save (< 100ms).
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

  // Create Rapid Response Dispatch record locally before background cloud upload.
  const effectiveRole = membership?.role ?? params.triggeredByRole;
  let dispatchId: string | null = null;
  let dispatch: RapidResponseDispatch | null = null;
  if (DISPATCH_ALLOWED_ROLES.has(effectiveRole)) {
    dispatchId = createId();
    dispatch = {
      id: dispatchId,
      companyId,
      regionId: params.site?.regionId ?? membership?.regionId ?? undefined,
      zoneId: params.site?.zoneId ?? membership?.zoneId ?? undefined,
      siteId: siteId ?? undefined,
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
    } catch {
      // Non-fatal: dispatch remains skipped if table unavailable.
    }
  }

  const canUpload =
    Boolean(supabase) &&
    isCloudConfigured() &&
    isSupabaseAuthenticated() &&
    isBrowserOnline() &&
    Boolean(membership?.companyId);

  // 4. Run cloud patrol_events + rapid_response_dispatches inserts in background (5s timeout).
  const cloudPromise = (async (): Promise<{
    uploaded: boolean;
    dispatchId: string | null;
    bannerMessage: string;
  }> => {
    let uploaded = false;

    if (canUpload && supabase && membership) {
      const cloudRow = eventToRow(
        {
          id: localLog.id,
          siteId,
          deviceId,
          sequenceNumber: localLog.sequenceNumber,
          prevEventHash: localLog.prevEventHash,
          eventHash: localLog.eventHash,
          kind: "SOS",
          guardId: localLog.guardId,
          timestampUtc: localLog.timestampUtc,
          deviceUploadUtc: timestamp,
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
        const insertRes = await withAbortTimeout(async (signal) => {
          const query = supabase!.from("patrol_events").insert(cloudRow);
          if (typeof (query as any).abortSignal === "function") {
            return await (query as any).abortSignal(signal);
          }
          return await query;
        }, SOS_CLOUD_TIMEOUT_MS);

        const error = insertRes?.error;
        if (!error) {
          uploaded = true;
        } else if (error.code === "23505") {
          // Verify that THIS exact SOS event row exists before confirming upload.
          try {
            const verifyRes = await withAbortTimeout(async (signal) => {
              const q = supabase!
                .from("patrol_events")
                .select("event_id, kind, status")
                .eq("event_id", eventId)
                .maybeSingle();
              if (typeof (q as any).abortSignal === "function") {
                return await (q as any).abortSignal(signal);
              }
              return await q;
            }, SOS_CLOUD_TIMEOUT_MS);
            if (!verifyRes?.error && verifyRes?.data?.event_id === eventId) {
              uploaded = true;
            }
          } catch {
            uploaded = false;
          }
        }

        if (uploaded) {
          await db.logs.update(eventId, {
            syncedAtUtc: timestamp,
            retryCount: 0,
            lastSyncError: null,
          } as any);
        } else {
          await db.logs.update(eventId, {
            retryCount: 1,
            lastSyncError: error?.message || "23505 verification failed for SOS event",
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

      if (dispatch && dispatchId) {
        try {
          const remoteDispatch = toRemoteRapidResponse(dispatch, membership.companyId);
          const dispatchRes = await withAbortTimeout(async (signal) => {
            const query = supabase!.from("rapid_response_dispatches").insert(remoteDispatch);
            if (typeof (query as any).abortSignal === "function") {
              return await (query as any).abortSignal(signal);
            }
            return await query;
          }, SOS_CLOUD_TIMEOUT_MS);
          if (!dispatchRes?.error || dispatchRes.error.code === "23505") {
            await db.rapidResponseDispatches.update(dispatchId, { syncedAtUtc: timestamp });
          }
        } catch {
          // Non-fatal: dispatch remains queued locally in Dexie.
        }
      }
    }

    const bannerMessage = uploaded ? SOS_BANNER_UPLOADED : SOS_BANNER_OFFLINE;
    params.onCloudResult?.({ uploaded, dispatchId, bannerMessage });
    return { uploaded, dispatchId, bannerMessage };
  })();

  return {
    eventId,
    dispatchId,
    uploaded: false,
    bannerMessage: canUpload ? SOS_BANNER_SENDING : SOS_BANNER_OFFLINE,
    backupUrl,
    smsBody,
    lat: loc.lat,
    lng: loc.lng,
    accuracyMeters: loc.accuracyMeters,
    gpsSource: loc.gpsSource,
    cloudPromise,
  };
}
