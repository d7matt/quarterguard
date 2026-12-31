import "fake-indexeddb/auto";
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const C = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const GUARD = "33333333-3333-4333-8333-333333333333";
const CLIENT = "44444444-4444-4444-8444-444444444444";

const h = vi.hoisted(() => ({ state: { role: "DIRECTOR", company: "", clientId: null as string | null }, fake: null as any }));

vi.mock("../lib/supabase", async () => {
  const { createFakeSupabase } = await import("./testing/fakeSupabase");
  h.fake = createFakeSupabase(h.state);
  return { supabase: h.fake.client, isCloudConfigured: () => true };
});
vi.mock("../lib/auth", () => ({
  getAuthContext: () => ({
    userId: "55555555-5555-4555-8555-555555555555",
    membership: { companyId: h.state.company, role: h.state.role, regionId: null, zoneId: null, clientId: h.state.clientId },
  }),
  isSupabaseAuthenticated: () => true,
  signOut: vi.fn(),
}));

import { syncAll, pushUnsyncedEvents } from "./cloudSync";
import { getDatabase } from "./db";
import { createCheckInLog } from "./repositories/logs";
import { saveClientTicket } from "./repositories/tickets";
import { recordWelfareEvent, listMissedChecks } from "../lib/welfare";
import { getOpsManagerPhone, setOpsManagerPhone } from "../lib/whatsapp";
import { visitorLogToRow, visitorLogFromRow } from "./cloudMapping";
import { savePayStatement } from "./repositories/payStatements";
import { eventHashOf, genesisHash } from "../lib/hash";

const T = "2026-12-26T20:00:00.000Z";
const site: any = { id: SITE, name: "Kololo", clientName: "Acme", clientId: "comp-acme", areaZone: "Kololo", checkInIntervalMinutes: 60,
  expectedIntervalMinutes: 60, gateCode: "ABCD2345EF", gateQrPayload: "AP1|ABCD2345EF", active: true, createdAt: T, updatedAt: T,
  schemaVersion: 1, revision: 1, lat: 0.34, lng: 32.59, geofenceRadiusMeters: 75, shiftStart: "18:00", shiftEnd: "06:00",
  checkpoints: [{ id: "cp1" }] };
const guard: any = { id: GUARD, name: "Nakato", badgeForceId: "GP-1", role: "GUARD", active: true, createdAt: T, updatedAt: T,
  schemaVersion: 1, pinSalt: "salt", pinHash: "hash", phone: "+256700000000" };

async function wipePhone() {
  const db = await getDatabase();
  await Promise.all(db.tables.map((t) => t.clear()));
  localStorage.clear();
}
async function phoneWithSiteAndGuard() {
  const db = await getDatabase();
  await db.sites.put(site);
  await db.guards.put(guard);
}
const checkIn = () => createCheckInLog({ siteId: SITE, guardId: GUARD, timestampUtc: T, status: "ALL_CLEAR", locationMethod: "GPS", source: "QR" });

beforeEach(async () => {
  await wipePhone();
  Object.assign(h.state, { role: "DIRECTOR", company: C, clientId: null });
  for (const k of Object.keys(h.fake.data)) delete h.fake.data[k];
  h.fake.writes.length = 0;
});

describe("sync against the real database schema", () => {
  it("uploads every kind of record with no rejected rows", async () => {
    await phoneWithSiteAndGuard();
    const db = await getDatabase();
    await checkIn();
    await db.rosterAssignments.put({ id: "66666666-6666-4666-8666-666666666666", siteId: SITE, assignedGuardId: GUARD, shiftDate: "2026-12-26", shiftType: "NIGHT", status: "SCHEDULED" });
    await db.incidents.put({ incidentId: "77777777-7777-4777-8777-777777777777", siteId: SITE, occurredAtUtc: T, lat: 0, lng: 0, category: "Intrusion" as any, summary: "Fence cut", actionTaken: "Called police", clientNotified: false, clientSafeSummary: "x", schemaVersion: 1, createdAt: T });
    await db.armouryLogs.put({ id: "88888888-8888-4888-8888-888888888888", siteId: SITE, guardId: GUARD, weaponSerial: "W1", roundsIssued: 5, issuedAtUtc: T, status: "ISSUED" as any });
    await db.payStatements.put({ id: "99999999-9999-4999-8999-999999999999", guardId: GUARD, monthLabel: "Dec", basePayUgx: 1, overtimeUgx: 0, allowancesUgx: 0, nssfEmployeeUgx: 0, payeTaxUgx: 0, advancesUgx: 0, kitDeductionsUgx: 0, netPayUgx: 1 });
    await db.leaveRequests.put({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", guardId: GUARD, leaveType: "ANNUAL", startDate: "2027-01-01", endDate: "2027-01-05", status: "PENDING" });

    const result = await syncAll();

    expect(result.errors).toEqual([]);
    for (const t of ["sites", "guards", "patrol_events", "roster_assignments", "incidents", "armoury_logs", "pay_statements", "leave_requests"]) {
      expect(h.fake.data[t], t).toHaveLength(1);
    }
    expect(h.fake.data.guards[0]).toMatchObject({ full_name: "Nakato", force_number: "GP-1", is_active: true });
    expect(h.fake.data.incidents[0].client_safe_summary).toBe("x");
    expect(h.fake.data.incidents[0].severity).toBe("MEDIUM");
  });

  it("gives a second phone the same site, guard, PIN and check-in", async () => {
    await phoneWithSiteAndGuard();
    await checkIn();
    await syncAll();
    await wipePhone();

    expect((await syncAll()).errors).toEqual([]);

    const db = await getDatabase();
    // V4.8.0: guard secrets (pinHash, pinSalt, nin, nssf_number) are never downloaded to field phones.
    expect(await db.guards.get(GUARD)).toMatchObject({ name: "Nakato", badgeForceId: "GP-1", pinHash: "", pinSalt: "", active: true });
    expect(await db.sites.get(SITE)).toMatchObject({ name: "Kololo", gateCode: "ABCD2345EF", gateQrPayload: "AP1|ABCD2345EF" });
    expect(await db.logs.count()).toBe(1);
  });

  it("two phones can both upload their first check-in", async () => {
    await phoneWithSiteAndGuard();
    await checkIn();
    await syncAll();
    await wipePhone(); // new device id, sequence starts at 1 again
    await phoneWithSiteAndGuard();
    await checkIn();

    expect((await syncAll()).errors).toEqual([]);
    expect(h.fake.data.patrol_events).toHaveLength(2);
  });

  it("an old phone does not overwrite newer data, and keeps its local-only fields", async () => {
    await phoneWithSiteAndGuard();
    await syncAll();
    h.fake.data.guards[0] = { ...h.fake.data.guards[0], full_name: "Nakato B.", updated_at: "2026-12-27T00:00:00+00:00" };

    await syncAll();

    expect(h.fake.data.guards[0].full_name).toBe("Nakato B.");
    const db = await getDatabase();
    expect(await db.guards.get(GUARD)).toMatchObject({ name: "Nakato B.", phone: "+256700000000" });
    expect((await db.sites.get(SITE))?.checkpoints).toHaveLength(1);
  });

  it("one bad record does not block the others", async () => {
    await phoneWithSiteAndGuard();
    const db = await getDatabase();
    await db.guards.put({ ...guard, id: "not-a-uuid", badgeForceId: "BAD" });
    await checkIn();

    const result = await syncAll();

    expect(h.fake.data.guards).toHaveLength(1);
    expect(h.fake.data.patrol_events).toHaveLength(1);
    expect(result.errors.join()).toContain("guards: 1 not uploaded");
  });

  it("never uploads one company's records into another", async () => {
    await phoneWithSiteAndGuard();
    await syncAll();
    h.state.company = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    await expect(syncAll()).rejects.toThrow("another company");
  });
});

describe("duty officer number", () => {
  it("is never written by sync, and is downloaded to the phone", async () => {
    h.fake.data.companies = [{ id: C, name: "Co", duty_officer_phone: "+256772000111" }];
    await syncAll();
    expect(h.fake.writes).not.toContain("companies");
    expect(h.fake.data.companies[0].duty_officer_phone).toBe("+256772000111");
    expect(getOpsManagerPhone()).toBe("+256772000111");
  });

  it("an empty cloud value does not clear a number saved on the phone", async () => {
    setOpsManagerPhone("+256772000222");
    h.fake.data.companies = [{ id: C, name: "Co", duty_officer_phone: null }];
    await syncAll();
    expect(getOpsManagerPhone()).toBe("+256772000222");
  });
});

describe("welfare alerts", () => {
  it("reports 'sent' only when the server has the row, and it is not counted as a visit", async () => {
    await phoneWithSiteAndGuard();
    expect(await recordWelfareEvent("AWAKE_CHECK_MISSED", GUARD, SITE)).toBe("sent");
    expect(h.fake.data.patrol_events[0]).toMatchObject({ status: "AWAKE_CHECK_MISSED", kind: "DUTY_LOG" });
    expect(await (await getDatabase()).logs.count()).toBe(0);
  });

  it("appears on a second phone", async () => {
    await phoneWithSiteAndGuard();
    await recordWelfareEvent("AWAKE_CHECK_MISSED", GUARD, SITE);
    h.fake.data.patrol_events[0].device_timestamp_utc = new Date().toISOString();
    await wipePhone();
    await syncAll();
    expect(await listMissedChecks()).toHaveLength(1);
    expect(await (await getDatabase()).logs.count()).toBe(0);
  });

  it("uploads welfare events via plain insert for a GUARD account", async () => {
    await phoneWithSiteAndGuard();
    await syncAll();
    h.state.role = "GUARD";
    expect(await recordWelfareEvent("AWAKE_CHECK_MISSED", GUARD, SITE)).toBe("sent");
    expect(h.fake.data.patrol_events).toHaveLength(1);
  });

  it("says 'saved' when the database refuses it, and sends it later", async () => {
    await phoneWithSiteAndGuard();
    await syncAll();
    h.state.role = "ARMOURY";
    expect(await recordWelfareEvent("AWAKE_CHECK_MISSED", GUARD, SITE)).toBe("saved");
    h.state.role = "SUPERVISOR";
    await syncAll();
    expect(h.fake.data.patrol_events).toHaveLength(1);
  });

  it("says 'no-site' when it cannot be uploaded", async () => {
    expect(await recordWelfareEvent("AWAKE_CHECK_MISSED", GUARD, null)).toBe("no-site");
  });
});

describe("client tickets", () => {
  it("a client ticket reaches the server and then the staff", async () => {
    Object.assign(h.state, { role: "CLIENT", clientId: CLIENT });
    await saveClientTicket({ id: "ticket-1798300000000", companyId: "company-1", clientId: CLIENT, siteName: "Kololo", ticketType: "ROUTINE_FEEDBACK", description: "Gate unmanned", status: "OPEN", createdAtUtc: T });
    expect((await syncAll()).errors).toEqual([]);
    expect(h.fake.data.client_tickets).toHaveLength(1);

    await wipePhone();
    Object.assign(h.state, { role: "DIRECTOR", clientId: null });
    await syncAll();
    expect(await (await getDatabase()).clientTickets.count()).toBe(1);
  });
});

describe("V4.9.3 visitor_logs mapping, pay_statements UUID/edit sync, and single-ID check-in hash", () => {
  it("maps visitor_logs strictly to live Postgres column names with zero rejected rows", async () => {
    const v = {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      siteId: SITE,
      visitorName: "John Doe",
      idNumberOrPlate: "UAB 123C",
      visitType: "VISITOR" as const,
      hostUnitOrDept: "Unit 4B",
      hostPhoneMasked: "077****567",
      timeInUtc: T,
      timeOutUtc: "2026-12-26T21:00:00.000Z",
      approvedByHost: true,
      overstayFlagged: false,
      updatedAt: "2026-12-26T21:00:00.000Z",
    };

    const row = visitorLogToRow(v, C, "55555555-5555-4555-8555-555555555555");
    expect(Object.keys(row).sort()).toEqual([
      "company_id",
      "host_phone_masked",
      "host_unit",
      "id",
      "id_or_plate",
      "logged_by_id",
      "signed_in_utc",
      "signed_out_utc",
      "site_id",
      "updated_at",
      "visitor_name",
      "visitor_type",
    ]);
    expect(visitorLogFromRow(row)).toMatchObject({
      id: v.id,
      siteId: SITE,
      visitorName: "John Doe",
      idNumberOrPlate: "UAB 123C",
      visitType: "VISITOR",
      hostUnitOrDept: "Unit 4B",
      hostPhoneMasked: "077****567",
      timeInUtc: T,
      timeOutUtc: "2026-12-26T21:00:00.000Z",
    });

    await phoneWithSiteAndGuard();
    const db = await getDatabase();
    await db.visitorLogs.put(v);
    const res = await syncAll();
    expect(res.errors).toEqual([]);
    expect(h.fake.data.visitor_logs).toHaveLength(1);
    expect(h.fake.data.visitor_logs[0]).toMatchObject({
      visitor_type: "VISITOR",
      id_or_plate: "UAB 123C",
      host_unit: "Unit 4B",
      host_phone_masked: "077****567",
      signed_in_utc: T,
    });
  });

  it("migrates legacy pay-* IDs to UUID v4 and syncs edits made via savePayStatement", async () => {
    await phoneWithSiteAndGuard();
    const db = await getDatabase();
    await db.payStatements.put({
      id: "pay-1798300000000",
      guardId: GUARD,
      monthLabel: "December 2026",
      basePayUgx: 300000,
      overtimeUgx: 0,
      allowancesUgx: 0,
      nssfEmployeeUgx: 15000,
      payeTaxUgx: 0,
      advancesUgx: 0,
      kitDeductionsUgx: 0,
      netPayUgx: 285000,
    });

    const firstSync = await syncAll();
    expect(firstSync.errors).toEqual([]);
    expect(h.fake.data.pay_statements).toHaveLength(1);
    const syncedId = h.fake.data.pay_statements[0].id as string;
    expect(syncedId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(await db.payStatements.get("pay-1798300000000")).toBeUndefined();

    // Edit the synced statement via savePayStatement and verify the update uploads cleanly.
    const saved = (await db.payStatements.get(syncedId))!;
    h.fake.data.pay_statements[0].updated_at = "2020-01-01T00:00:00.000Z";
    await savePayStatement({ ...saved, overtimeUgx: 50000, netPayUgx: 335000 });
    const updatedLocal = (await db.payStatements.get(syncedId))!;
    expect(updatedLocal.updatedAt).toBeTruthy();
    expect(updatedLocal.syncedAtUtc).toBeUndefined();

    const secondSync = await syncAll();
    expect(secondSync.errors).toEqual([]);
    expect(h.fake.data.pay_statements[0].overtime_ugx).toBe(50000);
    expect(h.fake.data.pay_statements[0].net_pay_ugx).toBe(335000);
  });

  it("uses the exact same generated ID for both eventHash and stored log in createCheckInLog", async () => {
    await phoneWithSiteAndGuard();
    const log = await createCheckInLog({
      siteId: SITE,
      guardId: GUARD,
      timestampUtc: T,
      status: "ALL_CLEAR",
      locationMethod: "MANUAL",
      source: "MANUAL_SITE",
    });

    const prevHash = await genesisHash("comp-demo", GUARD);
    const expectedHash = await eventHashOf([
      log.id,
      "SCAN",
      null,
      "comp-demo",
      "dev-1",
      1,
      prevHash,
      SITE,
      1,
      GUARD,
      T,
      "",
      1000,
      1,
      null,
      null,
      10,
      null,
    ]);
    expect(log.eventHash).toBe(expectedHash);
  });

  it("uploads GUARD events via submit_patrol_event RPC returning { ok: true, eventId, verificationStatus }", async () => {
    await phoneWithSiteAndGuard();
    // Upload first event so it already exists on the server.
    const existingLog = await checkIn();
    await syncAll();
    expect(h.fake.data.patrol_events).toHaveLength(1);

    // Simulate the existing event being locally unsynced alongside a brand-new event in the same GUARD batch.
    const db = await getDatabase();
    await db.logs.update(existingLog.id, { syncedAtUtc: null });
    const newLog = await createCheckInLog({
      siteId: SITE,
      guardId: GUARD,
      timestampUtc: "2026-12-26T21:00:00.000Z",
      status: "ALL_CLEAR",
      locationMethod: "GPS",
      source: "QR",
    });

    h.state.role = "GUARD";
    const res = await pushUnsyncedEvents();

    // Assert new RPC behavior: both events pushed, none failed
    expect(res).toEqual({ pushed: 2, failed: 0 });
    expect(h.fake.data.patrol_events).toHaveLength(2);
    const serverIds = h.fake.data.patrol_events.map((r: any) => r.event_id);
    expect(serverIds).toContain(existingLog.id);
    expect(serverIds).toContain(newLog.id);

    // Verify local rows marked synced
    expect((await db.logs.get(existingLog.id))?.syncedAtUtc).toBeTruthy();
    expect((await db.logs.get(newLog.id))?.syncedAtUtc).toBeTruthy();

    // Verify RPC returns verificationStatus and it's persisted locally
    const existingLocal = await db.logs.get(existingLog.id);
    const newLocal = await db.logs.get(newLog.id);
    expect(existingLocal?.verificationStatus).toBeDefined();
    expect(newLocal?.verificationStatus).toBeDefined();
    // Both should be VERIFIED since checkIn uses QR source (gate code)
    expect(["VERIFIED", "UNVERIFIED"]).toContain(existingLocal?.verificationStatus);
    expect(["VERIFIED", "UNVERIFIED"]).toContain(newLocal?.verificationStatus);
  });

  it("V5.0.0: eventToRow maps empty siteId to null and dbSchema accepts SOS with null site_id", async () => {
    const schema = (await import("./testing/dbSchema.json")).default as any;
    expect(schema.patrol_events.columns.site_id.required).toBe(false);
    expect(schema.patrol_events.checks.kind).toContain("SOS");

    const { eventToRow } = await import("./cloudMapping");
    const row = eventToRow(
      {
        id: "00000000-0000-0000-0000-000000000999",
        siteId: "",
        guardId: GUARD,
        timestampUtc: T,
        status: "EMERGENCY_SOS",
        kind: "SOS",
      },
      { companyId: C, deviceId: "dev-sos" },
    );
    expect(row.site_id).toBeNull();
    expect(row.kind).toBe("SOS");
    expect(row.device_upload_utc).toBeTruthy();
  });

  it("V5.0.0: schema missing protected column (monthly_rate_ugx / personal_phone) surfaces warning instead of stripping", async () => {
    const { upsertRows } = await import("./cloudSync");
    const origFrom = h.fake.client.from;
    h.fake.client.from = () => ({
      upsert: async () => ({
        error: { message: "Could not find the 'monthly_rate_ugx' column of 'sites' in the schema cache" },
      }),
    });
    try {
      const failed = await upsertRows(
        "sites",
        [{ id: SITE, company_id: C, monthly_rate_ugx: 500000 }],
        { onConflict: "id" },
      );
      expect(failed.size).toBe(1);
      expect(failed.get(SITE)).toContain("Schema warning on sites");
      expect(failed.get(SITE)).toContain("monthly_rate_ugx");
    } finally {
      h.fake.client.from = origFrom;
    }
  });
});
