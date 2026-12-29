import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import "fake-indexeddb/auto";

const insertSpy = vi.fn();
const maybeSingleSpy = vi.fn();
const selectEqSpy = vi.fn(() => ({ maybeSingle: maybeSingleSpy }));
const selectSpy = vi.fn(() => ({ eq: selectEqSpy }));
const mockFrom = vi.fn(() => ({ insert: insertSpy, select: selectSpy }));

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

  it("online Hold-to-SOS immediately opens SMS backup, uploads EMERGENCY_SOS in background, and confirms", async () => {
    const res = await triggerAutomaticSosAlert({
      site: sampleSite,
      guard: sampleGuard,
      triggeredByRole: "DIRECTOR",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: "+256700123456",
    });

    expect(res.backupUrl.startsWith("sms:+256700123456?body=")).toBe(true);
    expect(res.gpsSource).toBe("GPS");
    const cloud = await res.cloudPromise;
    expect(cloud?.uploaded).toBe(true);
    expect(cloud?.bannerMessage).toBe(SOS_BANNER_UPLOADED);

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

  it("verifies exact event_id on 23505 collision before confirming SOS upload", async () => {
    insertSpy.mockResolvedValueOnce({ error: { code: "23505", message: "duplicate key" } });
    maybeSingleSpy.mockResolvedValueOnce({ data: null, error: null });

    const missing = await triggerAutomaticSosAlert({
      site: null,
      guard: sampleGuard,
      triggeredByRole: "GUARD",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: null,
    });
    const missingCloud = await missing.cloudPromise;
    expect(missingCloud?.uploaded).toBe(false);
    expect(missingCloud?.bannerMessage).toBe(SOS_BANNER_OFFLINE);
    expect(selectSpy).toHaveBeenCalledWith("event_id, kind, status");
    expect(selectEqSpy).toHaveBeenCalledWith("event_id", missing.eventId);

    const db = await getDatabase();
    const savedMissing = await db.logs.get(missing.eventId);
    expect(savedMissing?.siteId).toBeNull();
    expect(savedMissing?.deviceUploadUtc).toBeTruthy();
    expect(savedMissing?.syncedAtUtc).toBeUndefined();

    // Now simulate matching SOS row existing on server
    insertSpy.mockResolvedValueOnce({ error: { code: "23505", message: "duplicate key" } });
    const confirmed = await triggerAutomaticSosAlert({
      site: null,
      guard: sampleGuard,
      triggeredByRole: "GUARD",
      triggeredById: sampleGuard.id,
      dutyOfficerPhone: null,
    });
    // Re-mock maybeSingle for second call before awaiting
    maybeSingleSpy.mockResolvedValueOnce({
      data: { event_id: confirmed.eventId, kind: "SOS", status: "EMERGENCY_SOS" },
      error: null,
    });
    const confirmedCloud = await confirmed.cloudPromise;
    expect(confirmedCloud?.uploaded).toBe(true);
    expect(confirmedCloud?.bannerMessage).toBe(SOS_BANNER_UPLOADED);
  });

  it("applies escalating PIN lockouts (5m -> 30m -> 4h) without resetting across guard switches", async () => {
    const { clearPinAttempts, recordFailedPinAttempt, getPinWrongCount, PIN_LOCKOUT_LEVEL_1_MS, PIN_LOCKOUT_LEVEL_2_MS, PIN_LOCKOUT_LEVEL_3_MS } = await import("./pin");
    clearPinAttempts("g-test-1");
    clearPinAttempts("g-test-2");

    let last = { wrongCount: 0, lockedUntil: null as number | null, lockoutMs: null as number | null };
    for (let i = 0; i < 5; i += 1) {
      last = recordFailedPinAttempt("g-test-1");
    }
    expect(last.wrongCount).toBe(5);
    expect(last.lockoutMs).toBe(PIN_LOCKOUT_LEVEL_1_MS);

    // Switching to another guard does not reset g-test-1's failed attempts.
    recordFailedPinAttempt("g-test-2");
    expect(getPinWrongCount("g-test-1")).toBe(5);

    for (let i = 0; i < 5; i += 1) {
      last = recordFailedPinAttempt("g-test-1");
    }
    expect(last.wrongCount).toBe(10);
    expect(last.lockoutMs).toBe(PIN_LOCKOUT_LEVEL_2_MS);

    for (let i = 0; i < 5; i += 1) {
      last = recordFailedPinAttempt("g-test-1");
    }
    expect(last.wrongCount).toBe(15);
    expect(last.lockoutMs).toBe(PIN_LOCKOUT_LEVEL_3_MS);

    clearPinAttempts("g-test-1");
    clearPinAttempts("g-test-2");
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
    await res.cloudPromise;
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
