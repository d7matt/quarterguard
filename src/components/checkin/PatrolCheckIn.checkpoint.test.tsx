import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node/jsdom.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PatrolCheckIn } from "./PatrolCheckIn";
import { getDatabase } from "../../storage/dataService";
import { sha256Hex } from "../../lib/hash";

const hoisted = vi.hoisted(() => {
  const capturedUpsert: any[][] = [];
  const upsertMock = vi.fn(async (_rows: any, _opts: any) => {
    capturedUpsert.push([_rows, _opts]);
    return { error: null };
  });
  const queryMock = vi.fn(async () => ({ data: [], error: null }));
  return { capturedUpsert, upsertMock, queryMock };
});

vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: () => ({
      upsert: hoisted.upsertMock,
      select: () => ({ eq: () => hoisted.queryMock }),
      eq: () => hoisted.queryMock,
    }),
  },
  isCloudConfigured: () => true,
}));

vi.mock("../../lib/auth", () => ({
  getAuthContext: () => ({
    userId: "u1",
    email: "u@x.com",
    membership: { companyId: "comp-real", role: "GUARD", regionId: null, zoneId: null, clientId: null },
    regions: [],
    zones: [],
    isSupabaseAuthenticated: true,
  }),
  isSupabaseAuthenticated: () => true,
  verifyGuardPin: async (guard: { pinSalt: string; pinHash: string }, pin: string) => {
    if (!guard.pinHash || !guard.pinSalt) return false;
    return (await sha256Hex(`${pin}|${guard.pinSalt}`)) === guard.pinHash;
  },
}));

const PIN = "1234";
const SALT = "seed-1042";

async function seedGuardAndSite(opts: { checkpoints?: any[]; enforceOrder?: boolean; postOrdersVersion?: number } = {}) {
  const pinHash = await sha256Hex(`${PIN}|${SALT}`);
  const db = await getDatabase();
  await db.sites.add({
    id: "s1",
    name: "Multi Checkpoint Site",
    clientName: "Client X",
    clientId: "comp-real",
    areaZone: "Zone",
    checkInIntervalMinutes: 30,
    gateCode: "GATE-001",
    gateQrPayload: "AP1|GATE-001",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
    revision: 1,
    lat: 0.3475,
    lng: 32.5825,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    checkpoints: opts.checkpoints ?? [
      { id: "cp1", code: "CP-A", label: "Gate A", sequenceOrder: 1 },
      { id: "cp2", code: "CP-B", label: "Gate B", sequenceOrder: 2 },
      { id: "cp3", code: "CP-C", label: "Gate C", sequenceOrder: 3 },
    ],
    enforceOrder: opts.enforceOrder ?? false,
    postOrdersVersion: opts.postOrdersVersion ?? 1,
  });
  await db.guards.add({
    id: "g1",
    name: "Tendo Muwanga",
    badgeForceId: "GP-1042",
    role: "GUARD",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
    pinSalt: SALT,
    pinHash,
  });
}

function mockGeolocation() {
  vi.stubGlobal("navigator", {
    ...((globalThis as any).navigator ?? {}),
    geolocation: {
      getCurrentPosition: vi.fn((cb: any) =>
        cb({
          coords: { latitude: 0.3475, longitude: 32.5825, accuracy: 5 },
          timestamp: Date.now(),
        }),
      ),
    },
    mediaDevices: {
      getUserMedia: vi.fn(async () => ({
        getTracks: () => [],
      } as any)),
    },
  });
}

beforeEach(async () => {
  hoisted.upsertMock.mockClear();
  hoisted.capturedUpsert.length = 0;
  const db = await getDatabase();
  await db.logs.clear();
  await db.sites.clear();
  await db.guards.clear();
  await db.meta.clear();
  await seedGuardAndSite();
});

afterEach(async () => {
  const db = await getDatabase();
  await db.logs.clear();
  await db.sites.clear();
  await db.guards.clear();
  await db.meta.clear();
});

describe("multi-checkpoint ordered routes (V4 Wave 1)", () => {
  it("renders checkpoint progress for a site with checkpoints", async () => {
    mockGeolocation();
    (window as any).BarcodeDetector = class {
      async detect() {
        return [{ rawValue: "AP1|GATE-001" }];
      }
    };

    render(<PatrolCheckIn />);
    const startBtn = screen.getByText("Start camera");

    await waitFor(() => {
      expect(screen.getByText("Multi Checkpoint Site").textContent).toBe("Multi Checkpoint Site");
    });

    // Select site via QR.
    fireEvent.click(startBtn);
    await waitFor(() => {
      expect(screen.getByText("Verified QR Scan").textContent).toBe("Verified QR Scan");
    });

    // Checkpoint progress should render.
    expect(screen.getByText("0 of 3 checkpoints scanned").textContent).toBe("0 of 3 checkpoints scanned");
    expect(screen.getByText("#1 Gate A (CP-A)").textContent).toBe("#1 Gate A (CP-A)");
    expect(screen.getByText("#2 Gate B (CP-B)").textContent).toBe("#2 Gate B (CP-B)");
    expect(screen.getByText("#3 Gate C (CP-C)").textContent).toBe("#3 Gate C (CP-C)");
  });

  it("does not flag OUT_OF_SEQUENCE when enforceOrder is disabled", async () => {
    const db = await getDatabase();
    await db.sites.update("s1", { enforceOrder: false });

    mockGeolocation();
    (window as any).BarcodeDetector = class {
      async detect() {
        return [{ rawValue: "AP1|GATE-001" }];
      }
    };

    render(<PatrolCheckIn />);
    const startBtn = screen.getByText("Start camera");

    await waitFor(() => {
      expect(screen.getByText("Multi Checkpoint Site").textContent).toBe("Multi Checkpoint Site");
    });

    fireEvent.click(startBtn);
    await waitFor(() => {
      expect(screen.getByText("Verified QR Scan").textContent).toBe("Verified QR Scan");
    });

    expect(screen.queryByText(/OUT_OF_SEQUENCE/)).toBeNull();
  });
});
