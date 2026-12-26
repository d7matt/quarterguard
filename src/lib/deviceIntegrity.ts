import { Capacitor } from "@capacitor/core";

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

export async function clock(): Promise<DeviceClock> {
  if (Capacitor.isNativePlatform()) {
    // @ts-ignore - native plugin registered at runtime
    return (window as any).Capacitor.Plugins.DeviceIntegrity.clock();
  }
  // Browser fallback for web dev mode
  return { elapsedRealtimeMs: performance.now(), bootCount: 0 };
}

export async function startGps(onFix: (fix: GpsFix) => void): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const plugin = (window as any).Capacitor.Plugins.DeviceIntegrity;
    await plugin.startGps();
    plugin.addListener("fix", (f: GpsFix) => onFix(f));
    return;
  }
  // Browser fallback: use navigator.geolocation watchPosition
  if (navigator.geolocation) {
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
  if (Capacitor.isNativePlatform()) {
    await (window as any).Capacitor.Plugins.DeviceIntegrity.stopGps();
    return;
  }
}
