import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import "fake-indexeddb/auto";

const insertSpy = vi.fn();
const mockFrom = vi.fn(() => ({ insert: insertSpy }));

let mockOnline = true;
let mockAuthenticated = true;
let mockAuthCtx: any = {
  userId: "user-1",
  email: "officer@example.com",
  membership: {
    companyId: "00000000-0000-0000-0000-000000000001",
    role: "DIRECTOR",
    regionId: null,
    zoneId: null,
    clientId: null,
  },
};

vi.mock("./supabase", () => ({
  get supabase() {
    return { from: mockFrom };
  },
  isCloudConfigured: () => true,
}));

vi.mock("./auth", () => ({
  getAuthContext: () => mockAuthCtx,
  isSupabaseAuthenticated: () => mockAuthenticated,
}));

import { closeDatabase, getDatabase } from "../storage/db";
import { SOS_BANNER_OFFLINE, SOS_BANNER_UPLOADED, SOS_GPS_TIMEOUT_MS, triggerAutomaticSosAlert } from "./sosAlert";
import type { Guard, Site } from "../types/domain";

const sampleSite: Site = {
  id: "00000000-0000-0000-0000-000000000101",
  name: "Acacia Mall Gate A",
  clientName: "Acacia Corp",
  clientId: "00000000-0000-0000-0000-000000000201",
  areaZone: "Kololo",
  checkInIntervalMinutes: 60,
  gateCode: "AC-01",
  gateQrPayload: "AP1|AC-01",
  active: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  schemaVersion: 1,
  revision: 1,
  lat: 0.3292,
  lng: 32.5875,
  geofenceRadiusMeters: 75,
  shiftStart: "18:00",
  shiftEnd: "06:00",
  expectedIntervalMinutes: 60,
};

const sampleGuard: Guard = {
  id: "00000000-0000-0000-0000-000000000301",
  name: "Okello Peter",
  badgeForceId: "F-1042",
  role: "GUARD",
  active: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  schemaVersion: 1,
  pinSalt: "s",
  pinHash: "h",
};

describe("triggerAutomaticSosAlert (V4.9.9)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    insertSpy.mockResolvedValue({ error: null });
    mockOnline = true;
    mockAuthenticated = true;
    mockAuthCtx = {
      userId: "user-1",
      email: "officer@example.com",
      membership: {
        companyId: "00000000-0000-0000-0000-000000000001",
        role: "DIRECTOR",
        regionId: null,
        zoneId: null,
        clientId: null,
      },
    };

    Object.defineProperty(globalThis.navigator, "onLine", {
      configurable: true,
      get: () => mockOnline,
    });

    Object.defineProperty(globalThis.navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success) =>
          success({
            coords: { latitude: 0.3301, longitude: 32.5882, accuracy: 12 },
          }),
        ),
      },
    });

    await closeDatabase();
    const db = await getDatabase();
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("online Hold-to-SOS immediately inserts EMERGENCY_SOS into patrol_events and opens SMS backup", async () => {
    const res = await triggerAutomaticSosAlert({
      site: sampleSite,
      guard: sampleGuard,
      triggeredByRole: "DIRECTOR",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: "+256700123456",
    });

    expect(res.uploaded).toBe(true);
    expect(res.bannerMessage).toBe(SOS_BANNER_UPLOADED);
    expect(res.backupUrl.startsWith("sms:+256700123456?body=")).toBe(true);
    expect(res.gpsSource).toBe("GPS");

    expect(mockFrom).toHaveBeenCalledWith("patrol_events");
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        event_id: res.eventId,
        kind: "SOS",
        status: "EMERGENCY_SOS",
        notes: "HOLD-TO-SOS PANIC TRIGGERED",
        source: "MANUAL_SITE",
        verification_status: "UNVERIFIED",
        lat: 0.3301,
        lng: 32.5882,
      }),
    );

    const db = await getDatabase();
    const saved = await db.logs.get(res.eventId);
    expect(saved?.status).toBe("EMERGENCY_SOS");
    expect(saved?.kind).toBe("SOS");
    expect(saved?.syncedAtUtc).toBeTruthy();

    expect(res.dispatchId).toBeTruthy();
    expect(mockFrom).toHaveBeenCalledWith("rapid_response_dispatches");
  });

  it("offline Hold-to-SOS queues EMERGENCY_SOS in Dexie with syncedAtUtc: undefined and opens 999 backup when phone missing", async () => {
    mockOnline = false;
    mockAuthenticated = false;
    mockAuthCtx = null;

    const res = await triggerAutomaticSosAlert({
      site: sampleSite,
      guard: sampleGuard,
      triggeredByRole: "GUARD",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: null,
    });

    expect(res.uploaded).toBe(false);
    expect(res.bannerMessage).toBe(SOS_BANNER_OFFLINE);
    expect(res.backupUrl).toBe("tel:999");
    expect(insertSpy).not.toHaveBeenCalled();

    const db = await getDatabase();
    const saved = await db.logs.get(res.eventId);
    expect(saved).toBeTruthy();
    expect(saved?.status).toBe("EMERGENCY_SOS");
    expect(saved?.kind).toBe("SOS");
    expect(saved?.syncedAtUtc).toBeUndefined();
    expect(res.dispatchId).toBeNull();
  });

  it("falls back cleanly to site coordinates without blocking when GPS is slow or unavailable", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    Object.defineProperty(globalThis.navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((_success, error) => {
          // Simulate GPS failing/unavailable via timeout callback so alert never blocks.
          if (typeof error === "function") {
            error({ code: 3, message: "Timeout" });
          }
        }),
      },
    });

    const promise = triggerAutomaticSosAlert({
      site: sampleSite,
      guard: sampleGuard,
      triggeredByRole: "GUARD",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: "+256700123456",
    });

    await vi.advanceTimersByTimeAsync(SOS_GPS_TIMEOUT_MS + 10);
    const res = await promise;

    expect(res.gpsSource).toBe("SITE_FALLBACK");
    expect(res.lat).toBe(sampleSite.lat);
    expect(res.lng).toBe(sampleSite.lng);
    expect(res.smsBody).toContain("0.32920, 32.58750 (site coords)");
  });
});
