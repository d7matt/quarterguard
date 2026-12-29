/**
 * Device clock & GPS helper.
 *
 * NOTE: Native Android mock-GPS / DeviceIntegrity hardware attestation is NOT
 * implemented in this build. Always report `isMock: false` truthfully unless a
 * real native detector plugin is explicitly installed and registered.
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
