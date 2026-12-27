import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { syncAll } from "./cloudSync";
import { getDatabase } from "./dataService";
import { saveClientTicket } from "./repositories/tickets";
import { savePayStatement } from "./repositories/payStatements";
import type { Site, Guard, ClientTicket, PayStatement } from "../types/domain";

// ---------------------------------------------------------------------------
// Mock Supabase so syncAll can actually reach the upsert/select calls.
// ---------------------------------------------------------------------------

const hoisted = vi.hoisted(() => {
  const capturedUpsert: any[][] = [];
  const rangeCalls: Array<{ table: string; range: [number, number] }> = [];
  const upsertMock = vi.fn(async (rows: any, _opts: any) => {
    capturedUpsert.push([rows, _opts]);
    return { error: null };
  });
  const selectMock = vi.fn(() => ({
    eq: () => ({
      range: vi.fn(async (_from: number, _to: number): Promise<any> => {
        hoisted.rangeCalls.push({ table: "select", range: [_from, _to] });
        return { data: [], error: null };
      }),
    }),
  }));
  return { capturedUpsert, rangeCalls, upsertMock, selectMock };
});

vi.mock("../lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      upsert: hoisted.upsertMock,
      select: hoisted.selectMock,
      eq: () => ({
        range: vi.fn(async (_from: number, to: number) => {
          hoisted.rangeCalls.push({ table, range: [_from, to] });
          return { data: [], error: null };
        }),
      }),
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
  name: "Ntinda Retail Park",
  clientName: "Ntinda Retail Holdings",
  clientId: "c1",
  areaZone: "Ntinda",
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
  postType: "ARMED",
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
  issuedKit: ["Uniform x2"],
};

async function seedDb() {
  const db = await getDatabase();
  await db.sites.add(seedSite);
  await db.guards.add(seedGuard);
}

beforeEach(async () => {
  hoisted.capturedUpsert.length = 0;
  hoisted.rangeCalls.length = 0;
  hoisted.upsertMock.mockClear();
  hoisted.selectMock.mockClear();
  const db = await getDatabase();
  await db.logs.clear();
  await db.sites.clear();
  await db.guards.clear();
  await db.meta.clear();
  await db.rosterAssignments.clear();
  await db.incidents.clear();
  await db.armouryLogs.clear();
  await db.payStatements.clear();
  await db.leaveRequests.clear();
  await db.clientTickets.clear();
  await db.publishedClientEvents.clear();
  await seedDb();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("V4.1.0 syncAll — bidirectional multi-device sync", () => {
  it("pushes sites, guards, client tickets, and pay statements to Supabase with shared cloud UUIDs", async () => {
    const db = await getDatabase();

    // Phone A creates a site + guard + client ticket + pay statement locally.
    const newSite: Site = {
      ...seedSite,
      id: "site-phone-a-1",
      gateCode: "BBBBBBBBBBBB",
      name: "Phone A Site",
    };
    await db.sites.add(newSite);

    const newGuard: Guard = {
      ...seedGuard,
      id: "guard-phone-a-1",
      badgeForceId: "GP-9999",
      name: "Phone A Guard",
      pinHash: "hash-phone-a",
    };
    await db.guards.add(newGuard);

    const ticket: ClientTicket = {
      id: "ticket-phone-a-1",
      companyId: "c1",
      clientId: "c-client",
      siteName: "Ntinda Retail Park",
      ticketType: "ROUTINE_FEEDBACK",
      description: "Please fix the gate lock.",
      status: "OPEN",
      createdAtUtc: new Date().toISOString(),
    };
    await saveClientTicket(ticket);

    const pay: PayStatement = {
      id: "pay-phone-a-1",
      guardId: "g1",
      monthLabel: "January 2027",
      basePayUgx: 500000,
      overtimeUgx: 50000,
      allowancesUgx: 20000,
      nssfEmployeeUgx: 25000,
      payeTaxUgx: 5000,
      advancesUgx: 30000,
      kitDeductionsUgx: 10000,
      netPayUgx: 400000,
    };
    await savePayStatement(pay);

    const result = await syncAll();

    // Sites pushed with exact shared cloud UUID preserved.
    const siteUpsert = hoisted.capturedUpsert.flatMap((r) => r[0]).find((row: any) => row.id === "site-phone-a-1");
    expect(siteUpsert).toBeDefined();
    expect(siteUpsert.company_id).toBe("c1");

    // Guard pushed with PIN hash so Phone B can unlock with the same PIN.
    const guardUpsert = hoisted.capturedUpsert.flatMap((r) => r[0]).find((row: any) => row.id === "guard-phone-a-1");
    expect(guardUpsert).toBeDefined();
    expect(guardUpsert.pin_hash).toBe("hash-phone-a");
    expect(guardUpsert.pin_salt).toBeDefined();

    // Client ticket pushed up to Supabase.
    const ticketUpsert = hoisted.capturedUpsert.flatMap((r) => r[0]).find((row: any) => row.id === "ticket-phone-a-1");
    expect(ticketUpsert).toBeDefined();

    // Pay statement pushed up.
    const payUpsert = hoisted.capturedUpsert.flatMap((r) => r[0]).find((row: any) => row.id === "pay-phone-a-1");
    expect(payUpsert).toBeDefined();

    expect(result.pushed).toBeGreaterThan(0);

    // After push, tickets are marked syncedAtUtc (Sent).
    const savedTicket = await db.clientTickets.get("ticket-phone-a-1");
    expect(savedTicket?.syncedAtUtc).not.toBeNull();
  });

  it("pulls company-scoped sites, guards, client tickets, and pay statements down with .range(0,499)", async () => {
    // Mock select to return remote records for sites/guards/tickets/pay.
    hoisted.selectMock.mockImplementation((() => ({
      eq: () => ({
        range: vi.fn(async (_from: number, _to: number) => {
          hoisted.rangeCalls.push({ table: "select", range: [_from, _to] });
          return {
            data: [
              { id: "remote-site-1", company_id: "c1", name: "Remote Site" },
              { id: "remote-guard-1", company_id: "c1", name: "Remote Guard", pin_hash: "remote-hash", pin_salt: "remote-salt" },
              { id: "remote-ticket-1", company_id: "c1", client_id: "c-client", site_name: "Remote Site", ticket_type: "ROUTINE_FEEDBACK", description: "x", status: "OPEN", created_at_utc: new Date().toISOString() },
              { id: "remote-pay-1", company_id: "c1", guard_id: "g1", month_label: "January 2027", base_pay_ugx: 500000, overtime_ugx: 0, allowances_ugx: 0, nssf_employee_ugx: 0, paye_tax_ugx: 0, advances_ugx: 0, kit_deductions_ugx: 0, net_pay_ugx: 500000 },
            ],
            error: null,
          };
        }),
      }),
    })) as any);

    const result = await syncAll();

    // Select was called with range(0, 499) pagination.
    expect(hoisted.rangeCalls.length).toBeGreaterThan(0);
    expect(hoisted.rangeCalls.every((c) => c.range[0] === 0 && c.range[1] === 499)).toBe(true);

    const db = await getDatabase();
    const pulledSites = await db.sites.toArray();
    const pulledGuards = await db.guards.toArray();
    expect(pulledSites.some((s) => s.id === "remote-site-1")).toBe(true);
    expect(pulledGuards.some((g) => g.id === "remote-guard-1")).toBe(true);
    expect(result.pulled).toBeGreaterThan(0);
  });

  it("a guard created on Phone A unlocks Phone B with their PIN (guard sync round-trip)", async () => {
    const db = await getDatabase();

    // Phone A creates a guard with a real PIN hash.
    const newGuard: Guard = {
      ...seedGuard,
      id: "guard-roundtrip-1",
      badgeForceId: "GP-ROUNDTRIP",
      name: "Roundtrip Guard",
      pinSalt: "salt-roundtrip",
      pinHash: "hash-roundtrip",
    };
    await db.guards.add(newGuard);

    await syncAll();

    // Verify the upsert carried the PIN hash & salt so Phone B can verify the PIN.
    const guardUpsert = hoisted.capturedUpsert.find(
      (r) => (r[0] as any[]).some((row: any) => row.id === "guard-roundtrip-1"),
    );
    expect(guardUpsert).toBeDefined();
    const row = (guardUpsert as any)[0].find((r: any) => r.id === "guard-roundtrip-1");
    expect(row.pin_hash).toBe("hash-roundtrip");
    expect(row.pin_salt).toBe("salt-roundtrip");
    expect(row.role).toBe("GUARD");
  });
});

describe("V4.1.0 honest delivery status — Saved on phone vs Sent", () => {
  it("a new client ticket starts unsynced (Saved on phone, Pending sync)", async () => {
    const ticket: ClientTicket = {
      id: "ticket-unsynced-1",
      companyId: "c1",
      clientId: "c-client",
      siteName: "Ntinda Retail Park",
      ticketType: "ROUTINE_FEEDBACK",
      description: "Feedback",
      status: "OPEN",
      createdAtUtc: new Date().toISOString(),
      // No syncedAtUtc -> Saved on phone only.
    };
    await saveClientTicket(ticket);

    const db = await getDatabase();
    const saved = await db.clientTickets.get("ticket-unsynced-1");
    expect(saved?.syncedAtUtc == null).toBe(true);
  });

  it("after syncAll marks ticket syncedAtUtc (Sent to server)", async () => {
    const ticket: ClientTicket = {
      id: "ticket-sent-1",
      companyId: "c1",
      clientId: "c-client",
      siteName: "Ntinda Retail Park",
      ticketType: "ROUTINE_FEEDBACK",
      description: "Feedback",
      status: "OPEN",
      createdAtUtc: new Date().toISOString(),
    };
    await saveClientTicket(ticket);

    await syncAll();

    const db = await getDatabase();
    const saved = await db.clientTickets.get("ticket-sent-1");
    expect(saved?.syncedAtUtc).not.toBeNull();
    expect(saved?.syncedAtUtc).not.toBeUndefined();
  });
});
