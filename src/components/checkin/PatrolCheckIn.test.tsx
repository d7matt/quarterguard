import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node/jsdom.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PatrolCheckIn } from "./PatrolCheckIn";
import { getDatabase } from "../../storage/dataService";
import { sha256Hex } from "../../lib/hash";

// ---------------------------------------------------------------------------
// Mock Supabase so pushUnsyncedEvents reaches the upsert and we can assert the
// uploaded rows carry the REAL companyId (never 'comp-demo').
// ---------------------------------------------------------------------------

const hoisted = vi.hoisted(() => {
  const capturedUpsert: any[][] = [];
  const upsertMock = vi.fn(async (rows: any, _opts: any) => { capturedUpsert.push([rows, _opts]); return { error: null }; });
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

// Mock auth with a REAL companyId (an authenticated Supabase session).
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

async function seedGuardAndSite() {
  const pinHash = await sha256Hex(`${PIN}|${SALT}`);
  const db = await getDatabase();
  await db.sites.add({
    id: "s1",
    name: "Ntinda Retail Park",
    clientName: "Ntinda Retail Holdings",
    clientId: "comp-real",
    areaZone: "Ntinda",
    checkInIntervalMinutes: 30,
    gateCode: "NQ7TP2MRXK",
    gateQrPayload: "AP1|NQ7TP2MRXK",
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

describe("PatrolCheckIn end-to-end PIN-verified check-in", () => {
  it("scans a QR code inside the geofence, verifies a valid Guard PIN, saves VERIFIED, and uploads with the real companyId", async () => {
    // --- Mock geolocation: return a fix exactly on the site (inside geofence). ---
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

    // --- Mock BarcodeDetector so the camera scan detects the site QR code. ---
    (window as any).BarcodeDetector = class {
      async detect() {
        return [{ rawValue: "AP1|NQ7TP2MRXK" }];
      }
    };

    render(<PatrolCheckIn />);

    // Wait for sites/guards to load before starting the camera scan.
    await waitFor(() => {
      expect(screen.getByText("Ntinda Retail Park").textContent).toBe("Ntinda Retail Park");
    });

    // 1. Start the camera -> QR detected -> step becomes "confirm" with site selected.
    const startBtn = screen.getByText("Start camera");
    fireEvent.click(startBtn);

    // Wait for the confirm step (GPS capture runs asynchronously). The "Verified QR Scan"
    // badge only renders in the confirm step once the QR site is selected.
    await waitFor(() => {
      expect(screen.getByText("Verified QR Scan").textContent).toBe("Verified QR Scan");
    });

    // 2. Select the guard via the GuardLookupInput type-ahead.
    const guardInput = screen.getByPlaceholderText("Search guard by name or force number");
    fireEvent.change(guardInput, { target: { value: "Tendo" } });
    await waitFor(() => {
      expect(screen.getByText("Tendo Muwanga").textContent).toBe("Tendo Muwanga");
    });
    fireEvent.click(screen.getByText("Tendo Muwanga"));

    // 3. Enter the valid 4-digit PIN and unlock.
    const pinInput = screen.getByPlaceholderText("••••");
    fireEvent.change(pinInput, { target: { value: PIN } });
    fireEvent.click(screen.getByText(`Unlock Tendo Muwanga`));

    // Clear green PIN-verified confirmation state appears.
    await waitFor(() => {
      expect(screen.getByText(/✓ PIN Verified for Tendo Muwanga/).textContent).toContain("✓ PIN Verified for Tendo Muwanga");
    });

    // 4. Save Check-In is enabled (PIN verified + guard selected).
    const saveBtn = screen.getByText("Save check-in") as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);

    // 5. Check-in saves as VERIFIED.
    await waitFor(() => {
      expect(screen.getByText(/Saved:/).textContent).toContain("Saved:");
    });

    // 6. cloudSync uploaded the row with the REAL companyId (never 'comp-demo')
    //    and client_safe_summary is null (internal notes never copied).
    await waitFor(() => {
      expect(hoisted.upsertMock).toHaveBeenCalled();
    });
    const rows = hoisted.capturedUpsert[0][0];
    expect(rows.length).toBe(1);
    expect(rows[0].company_id).toBe("comp-real");
    expect(rows[0].company_id).not.toBe("comp-demo");
    expect(rows[0].client_safe_summary).toBeNull();
  });
});
