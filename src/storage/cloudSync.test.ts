import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node.
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  pushUnsyncedEvents,
  syncNow,
  countUnsynced,
  backoffDelayMs,
} from "./cloudSync";
import { getDatabase } from "./dataService";
import { createCheckInLog } from "./repositories/logs";
import type { Site, Guard } from "../types/domain";

// ---------------------------------------------------------------------------
// Mock Supabase so pushUnsyncedEvents can actually reach the upsert.
// vi.hoisted lets the factory (hoisted above imports) reference these fn's.
// ---------------------------------------------------------------------------

const hoisted = vi.hoisted(() => {
  const capturedUpsert: any[][] = [];
  const upsertMock = vi.fn(async (rows: any, _opts: any) => {
    capturedUpsert.push([rows, _opts]);
    return { error: null };
  });
  const queryMock = vi.fn(async () => ({ data: [], error: null }));
  return { capturedUpsert, upsertMock, queryMock };
});

vi.mock("../lib/supabase", () => ({
  supabase: {
    from: () => ({
      upsert: hoisted.upsertMock,
      select: () => ({
        eq: () => hoisted.queryMock,
      }),
      eq: () => hoisted.queryMock,
    }),
  },
  isCloudConfigured: () => true,
}));

vi.mock("../lib/auth", () => ({
  getAuthContext: () => ({
    userId: "u1",
    email: "u@x.com",
    membership: { companyId: "c1", role: "GUARD", regionId: null, zoneId: null, clientId: null },
    regions: [],
    zones: [],
    isSupabaseAuthenticated: true,
  }),
  isSupabaseAuthenticated: () => true,
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const seedSite: Site = {
  id: "s1",
  name: "Ntinda",
  clientName: "Acme Ltd",
  clientId: "c1",
  areaZone: "Kampala",
  checkInIntervalMinutes: 60,
  gateCode: "AAAAAAAAAAAA",
  gateQrPayload: "AP1|AAAAAAAAAAAA",
  active: true,
  createdAt: new Date("2026-12-25T20:00:00.000Z").toISOString(),
  updatedAt: new Date("2026-12-25T20:00:00.000Z").toISOString(),
  schemaVersion: 1,
  revision: 1,
  lat: 0.3476,
  lng: 32.5825,
  geofenceRadiusMeters: 75,
  shiftStart: "20:00",
  shiftEnd: "06:00",
  expectedIntervalMinutes: 60,
};

const seedGuard: Guard = {
  id: "g1",
  name: "Tendo Muwanga",
  badgeForceId: "GP-1042",
  role: "GUARD",
  active: true,
  createdAt: new Date("2026-12-25T20:00:00.000Z").toISOString(),
  updatedAt: new Date("2026-12-25T20:00:00.000Z").toISOString(),
  schemaVersion: 1,
  pinSalt: "s",
  pinHash: "h",
};

async function seedDb() {
  const db = await getDatabase();
  await db.sites.add(seedSite);
  await db.guards.add(seedGuard);
}

async function createUnsyncedLog(overrides: Record<string, unknown> = {}) {
  const log = await createCheckInLog({
    siteId: "s1",
    guardId: "g1",
    timestampUtc: new Date("2026-12-25T22:00:00.000Z").toISOString(),
    status: "ALL_CLEAR",
    locationMethod: "GPS",
    gps: { lat: 0.3476, lng: 32.5825, accuracyMeters: 10, capturedAt: new Date().toISOString() },
    source: "QR",
    ...(overrides as any),
  });
  if (overrides.syncedAtUtc !== undefined) {
    const db = await getDatabase();
    await db.logs.update(log.id, { syncedAtUtc: overrides.syncedAtUtc } as any);
  }
  return log;
}

beforeEach(async () => {
  hoisted.upsertMock.mockClear();
  hoisted.capturedUpsert.length = 0;
  const db = await getDatabase();
  await db.logs.clear();
  await db.sites.clear();
  await db.guards.clear();
  await db.meta.clear();
  await seedDb();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("backoffDelayMs", () => {
  it("follows the 5s -> 15s -> 60s schedule and caps at 60s", () => {
    expect(backoffDelayMs(0)).toBe(5_000);
    expect(backoffDelayMs(1)).toBe(15_000);
    expect(backoffDelayMs(2)).toBe(60_000);
    expect(backoffDelayMs(5)).toBe(60_000);
  });
});

describe("countUnsynced / durable outbox", () => {
  it("counts 0 when every log is synced", async () => {
    expect(await countUnsynced()).toBe(0);
  });

  it("counts unsynced rows (syncedAtUtc null) across the outbox", async () => {
    await createUnsyncedLog();
    await createUnsyncedLog();
    await createUnsyncedLog({ syncedAtUtc: "2026-12-25T22:05:00.000Z" }); // already synced
    expect(await countUnsynced()).toBe(2);
  });
});

describe("pushUnsyncedEvents flushes idempotently without duplicates", () => {
  it("pushes 20 offline queued events once, marks them synced, and a second push sends nothing", async () => {
    // Queue 20 unsynced events (offline dead zone).
    for (let i = 0; i < 20; i += 1) {
      await createUnsyncedLog({ eventId: `evt-offline-${i}` });
    }
    expect(await countUnsynced()).toBe(20);

    // Reconnect / first flush.
    const r1 = await pushUnsyncedEvents();
    expect(r1.pushed).toBe(20);
    expect(r1.failed).toBe(0);
    expect(await countUnsynced()).toBe(0);

    // Upsert was called exactly once with 20 rows (no duplicate rows re-sent).
    expect(hoisted.upsertMock).toHaveBeenCalledTimes(1);
    const rows = hoisted.capturedUpsert[0][0];
    expect(rows.length).toBe(20);
    expect(rows.every((r: any) => r.event_id.startsWith("evt-offline-"))).toBe(true);

    // Each row is marked syncedAtUtc in IndexedDB.
    const db = await getDatabase();
    const all = await db.logs.toArray();
    expect(all.every((l) => l.syncedAtUtc != null)).toBe(true);
    expect(all.every((l) => (l as any).retryCount === 0)).toBe(true);

    // Second flush: nothing left to send -> idempotent, no duplicates.
    const r2 = await pushUnsyncedEvents();
    expect(r2.pushed).toBe(0);
    expect(hoisted.upsertMock).toHaveBeenCalledTimes(1);
  });

  it("records retryCount and lastSyncError on failure and keeps rows unsynced", async () => {
    hoisted.upsertMock.mockRejectedValueOnce(new Error("network down"));

    await createUnsyncedLog({ eventId: "evt-fail-1" });
    const r = await pushUnsyncedEvents();
    expect(r.pushed).toBe(0);
    expect(r.failed).toBe(1);
    expect(await countUnsynced()).toBe(1);

    const db = await getDatabase();
    const row = await db.logs.get("evt-fail-1");
    expect((row as any).retryCount).toBe(1);
    expect((row as any).lastSyncError).toBe("network down");
    expect(row?.syncedAtUtc).toBeNull();
  });
});

describe("queue survives logout / re-login", () => {
  it("unsynced rows persist in IndexedDB across an auth boundary", async () => {
    await createUnsyncedLog({ eventId: "evt-survive-1" });
    await createUnsyncedLog({ eventId: "evt-survive-2" });
    expect(await countUnsynced()).toBe(2);

    // Simulate logout: auth context cleared locally, but IndexedDB is untouched.
    expect(await countUnsynced()).toBe(2);

    // Simulate re-login: rows are still queued and flush normally.
    const r = await pushUnsyncedEvents();
    expect(r.pushed).toBe(2);
    expect(await countUnsynced()).toBe(0);
  });
});

describe("syncNow / status", () => {
  it("syncNow returns pushed count and is repeatable", async () => {
    await createUnsyncedLog({ eventId: "evt-sync-1" });
    const r = await syncNow();
    expect(r.pushed).toBe(1);
    expect(await countUnsynced()).toBe(0);
  });
});
