/**
 * GPS capture helper with permission, error and timeout handling.
 * Returns a result object so callers never have to catch exceptions.
 */

import type { GpsLocation } from "../types/domain";

export interface GpsResult {
  ok: boolean;
  location?: GpsLocation;
  error?: string;
}

export interface GpsOptions {
  timeoutMs?: number;
  enableHighAccuracy?: boolean;
  maximumAgeMs?: number;
}

const DEFAULT_TIMEOUT = 10000;

export async function captureGps(options: GpsOptions = {}): Promise<GpsResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  const enableHighAccuracy = options.enableHighAccuracy ?? true;
  const maximumAgeMs = options.maximumAgeMs ?? 0;

  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { ok: false, error: "Geolocation is not supported on this device." };
  }

  // Optional permission hint (not all browsers support it).
  try {
    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      const status = await navigator.permissions.query({ name: "geolocation" as PermissionName });
      if (status.state === "denied") {
        return { ok: false, error: "Location permission denied." };
      }
    }
  } catch {
    // Ignore permission API errors and fall through to getCurrentPosition.
  }

  return new Promise<GpsResult>((resolve) => {
    const timer = setTimeout(() => {
      resolve({ ok: false, error: "GPS timed out." });
    }, timeoutMs);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        const location: GpsLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          capturedAt: new Date(pos.timestamp).toISOString(),
        };
        resolve({ ok: true, location });
      },
      (err) => {
        clearTimeout(timer);
        resolve({ ok: false, error: err?.message || "GPS unavailable." });
      },
      { enableHighAccuracy, timeout: timeoutMs, maximumAge: maximumAgeMs },
    );
  });
}