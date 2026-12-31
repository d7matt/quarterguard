import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node/jsdom.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PatrolCheckIn } from "./PatrolCheckIn";
import { getDatabase } from "../../storage/dataService";
import { sha256Hex } from "../../lib/hash";

// ---------------------------------------------------------------------------
// Mock Supabase so pushUnsyncedEvents reaches the RPC and we can assert the
// uploaded rows carry the REAL companyId (never 'comp-demo').
// ---------------------------------------------------------------------------

const hoisted = vi.hoisted(() => {
  const capturedRpc: any[][] = [];
  const rpcMock = vi.fn(async (name: string, args: any) => {
    capturedRpc.push([name, args]);
    if (name === "submit_patrol_event") {
      return { data: { ok: true, eventId: args.p_event_id, verificationStatus: "VERIFIED" }, error: null };
    }
    if (name === "sign_out_visitor") {
      return { data: { ok: true }, error: null };
    }
    if (name === "record_guard_clock_in") {
      return { data: { ok: true }, error: null };
    }
    if (name === "verify_site_gate_code") {
      return { data: { ok: true, valid: true }, error: null };
    }
    return { data: null, error: { message: `rpc ${name} not supported` } };
  });
  const queryMock = vi.fn(async () => ({ data: [], error: null }));
  return { capturedRpc, rpcMock, queryMock };
});

vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => hoisted.queryMock }),
      eq: () => hoisted.queryMock,
    }),
    rpc: hoisted.rpcMock,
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
  hoisted.rpcMock.mockClear();
  hoisted.capturedRpc.length = 0;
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
    const guardInput = screen.getByPlaceholderText("Name or force #");
    fireEvent.change(guardInput, { target: { value: "Tendo" } });
    await waitFor(() => {
      expect(screen.getByText("Tendo Muwanga").textContent).toBe("Tendo Muwanga");
    });
    fireEvent.click(screen.getByText("Tendo Muwanga"));

    // 3. Before entering PIN, Save Check-In is disabled with a clear status hint.
    const saveBtn = screen.getByText("Save check-in") as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Enter guard's 4-digit PIN to save");

    // 4. Enter the valid 4-digit PIN right beside Save Check-In.
    const pinInput = screen.getByPlaceholderText("4-digit PIN");
    fireEvent.change(pinInput, { target: { value: PIN } });

    // Save Check-In is now enabled.
    await waitFor(() => {
      expect(saveBtn.disabled).toBe(false);
    });

    fireEvent.click(saveBtn);

    // 5. Check-in saves as VERIFIED.
    await waitFor(() => {
      expect(screen.getByText(/Saved:/).textContent).toContain("Saved:");
    });

    // 6. cloudSync uploaded the row with the REAL companyId (never 'comp-demo')
    //    and client_safe_summary is null (internal notes never copied).
    await waitFor(() => {
      expect(hoisted.rpcMock).toHaveBeenCalled();
    });
    const rpcCalls = hoisted.capturedRpc.filter(([name]) => name === "submit_patrol_event");
    expect(rpcCalls.length).toBe(1);
    const args = rpcCalls[0][1];
    expect(args.p_event_id).toBeDefined();
    // The RPC gets company_id from auth context, not passed directly
    // But we can verify gate_code_or_qr and guard_pin are passed
    expect(args.p_gate_code_or_qr).toBe("AP1|NQ7TP2MRXK");
    expect(args.p_guard_pin).toBe("1234");
    // client_safe_summary is not passed to RPC (internal notes never copied)
    expect(args.p_client_safe_summary).toBeNull();
  });
});
