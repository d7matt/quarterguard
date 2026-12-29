/**
 * Device clock & GPS helper with native Android mock-location detection.
 */

export interface DeviceClock {
  elapsedRealtimeMs: number;
  bootCount: number;
}

export interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
  elapsedRealtimeNanos: number;
  isMock: boolean;
}

/** True only when a native DeviceIntegrity plugin is actually registered at runtime. */
export function hasNativeDeviceIntegrity(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      (window as any).Capacitor?.Plugins?.DeviceIntegrity,
  );
}

/**
 * Calls the native Android DeviceIntegrity.checkMockLocation() plugin.
 * Safely returns `{ isMock: false }` on web or when the plugin is unavailable.
 */
export async function checkMockLocation(): Promise<{ isMock: boolean }> {
  if (!hasNativeDeviceIntegrity()) {
    return { isMock: false };
  }
  try {
    const plugin = (window as any).Capacitor.Plugins.DeviceIntegrity;
    if (typeof plugin?.checkMockLocation !== "function") {
      return { isMock: false };
    }
    const res = await plugin.checkMockLocation();
    return { isMock: Boolean(res?.isMock) };
  } catch {
    return { isMock: false };
  }
}

export async function clock(): Promise<DeviceClock> {
  return { elapsedRealtimeMs: performance.now(), bootCount: 0 };
}

export async function startGps(onFix: (fix: GpsFix) => void): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.geolocation) {
    navigator.geolocation.watchPosition((pos) => {
      onFix({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp,
        elapsedRealtimeNanos: 0,
        isMock: false,
      });
    });
  }
}

export async function stopGps(): Promise<void> {
  // No-op when using browser geolocation fallback.
}
