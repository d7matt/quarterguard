/**
 * App-level data service.
 *
 * This is the only entry point the UI should use. It wraps the repositories,
 * owns first-launch seed behaviour, and provides the guarded reset flow.
 *
 * Design choices:
 * - One service for the whole app, so seed/reset logic stays in one place.
 * - Seeding only happens once (meta flag "seeded").
 * - Logs are never overwritten by seed/sample-log actions.
 */

import type { AppMetaRecord, CheckInInput, CheckInLog, CheckInStatus, Guard, Site, ClientContract, ClientInvoice, RosterAssignment, CompanySubscription } from "../types/domain";
import {
  createCheckInLog,
  countLogs,
  getLog,
  listLogs,
  listLogsByGuard,
  listLogsBySite,
  removeLog,
} from "./repositories/logs";
import {
  createGuard,
  listGuards,
  removeGuard,
  updateGuard,
} from "./repositories/guards";
import {
  createSite,
  listSites,
  removeSite,
  updateSite,
} from "./repositories/sites";
import { createArmouryLog, listArmouryLogs } from "./repositories/armoury";
import { listIncidents } from "./repositories/incidents";
import { listVisitorLogs, listActiveVisitorLogs, createVisitorLog, signOutVisitor } from "./repositories/visitor";
import { listRosterAssignments } from "./repositories/roster";
import { publishEvent, listPublishedEvents, createNotification, listNotifications, acknowledgeNotification } from "./repositories/publishedEvents";
import { getDatabase, initDatabase, closeDatabase } from "./db";
import { hashGuardPin } from "../lib/pin";
import { isSupabaseAuthenticated } from "../lib/auth";

const SEED_FLAG = "seeded";
const SEED_FLAG_VALUE = "true";

export type DataService = {
  ready: Promise<void>;
  listSites: () => Promise<Site[]>;
  listGuards: () => Promise<Guard[]>;
  listLogs: () => Promise<CheckInLog[]>;
  listRosterAssignments: () => Promise<RosterAssignment[]>;
  listClientContracts: () => Promise<ClientContract[]>;
  listClientInvoices: () => Promise<ClientInvoice[]>;
  countLogs: () => Promise<number>;
  getLog: (id: string) => Promise<CheckInLog | undefined>;
  createSite: typeof createSite;
  createGuard: typeof createGuard;
  createCheckIn: typeof createCheckInLog;
  getDutyOfficer: () => Promise<Guard | undefined>;
  resetAll: () => Promise<void>;
  seedSampleLogs: () => Promise<number>;
  seedExecutiveDemo: () => Promise<void>;
};

/**
 * First-launch demo data. Names, clients, badge IDs and phone numbers are
 * fictional for testing only (SPEC.md section 5 "Seed data") and stripped
 * from production bundles (import.meta.env.PROD).
 */
const SEED_SITES: Omit<Site, "id" | "createdAt" | "updatedAt" | "schemaVersion">[] = import.meta.env.PROD ? [] : [
  {
    name: "Ntinda Retail Park",
    clientName: "Ntinda Retail Holdings",
    clientId: "comp-ntinda",
    areaZone: "Ntinda",
    checkInIntervalMinutes: 30,
    gateCode: "NQ7TP2MRXK",
    gateQrPayload: "AP1|NQ7TP2MRXK",
    address: "Ntinda Industrial Area, Kampala",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3475,
    lng: 32.5825,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
  {
    name: "Namanve Logistics Depot",
    clientName: "Namanve Freight Services",
    clientId: "comp-namanve",
    areaZone: "Namanve",
    checkInIntervalMinutes: 60,
    gateCode: "NV4W9CQK7D",
    gateQrPayload: "AP1|NV4W9CQK7D",
    address: "Namanve Logistics Zone, Kampala",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3512,
    lng: 32.5885,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
  {
    name: "Kololo Residential",
    clientName: "Kololo Estates",
    clientId: "comp-kololo",
    areaZone: "Kololo",
    checkInIntervalMinutes: 90,
    gateCode: "K5HD2JPQ8V",
    gateQrPayload: "AP1|K5HD2JPQ8V",
    address: "Kololo, Kampala",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3472,
    lng: 32.5822,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
  {
    name: "Buziga Industrial Park",
    clientName: "Buziga Manufacturing",
    clientId: "comp-buziga",
    areaZone: "Buziga",
    checkInIntervalMinutes: 120,
    gateCode: "BZ8TM3RFKX",
    gateQrPayload: "AP1|BZ8TM3RFKX",
    address: "Buziga, Kampala",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3520,
    lng: 32.5900,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
  {
    name: "Kyadondo Road Site",
    clientName: "Kyadondo Transport",
    clientId: "comp-kyadondo",
    areaZone: "Kyadondo",
    checkInIntervalMinutes: 45,
    gateCode: "KD7QX1MBVZ",
    gateQrPayload: "AP1|KD7QX1MBVZ",
    address: "Kyadondo, Kampala",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3490,
    lng: 32.5850,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
  {
    name: "Lubowa Workshop",
    clientName: "Lubowa Metal Works",
    clientId: "comp-lubowa",
    areaZone: "Lubowa",
    checkInIntervalMinutes: 30,
    gateCode: "LB2CX8SVRM",
    gateQrPayload: "AP1|LB2CX8SVRM",
    address: "Lubowa, Wakiso",
    notes: "Fictional demo site.",
    active: true,
    lat: 0.3510,
    lng: 32.5700,
    revision: 1,
    geofenceRadiusMeters: 75,
    shiftStart: "18:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 240,
    postType: "ARMED",
    assignedWeaponSerial: "UG-AK47-7721",
    assignedRounds: 10,
    dayShiftStart: "06:00",
    nightShiftStart: "18:00",
  },
];

const SEED_GUARDS: Omit<Guard, "id" | "createdAt" | "updatedAt" | "schemaVersion">[] = import.meta.env.PROD ? [] : [
  {
    name: "Tendo Muwanga",
    badgeForceId: "GP-1042",
    role: "SUPERVISOR",
    phone: "+256700000001",
    active: true,
    pinSalt: "seed-supervisor",
    pinHash: "",
  },
  {
    name: "Nakato Beatrice",
    badgeForceId: "GP-1043",
    role: "GUARD",
    phone: "+256700000002",
    active: true,
    pinSalt: "seed-1043",
    pinHash: "",
  },
  {
    name: "Owen Kato",
    badgeForceId: "GP-1044",
    role: "GUARD",
    phone: "+256700000003",
    active: true,
    pinSalt: "seed-1044",
    pinHash: "",
  },
  {
    name: "Rose Namusoke",
    badgeForceId: "GP-1045",
    role: "GUARD",
    phone: "+256700000004",
    active: true,
    pinSalt: "seed-1045",
    pinHash: "",
  },
  {
    name: "Patrick Byaruhanga",
    badgeForceId: "GP-1046",
    role: "GUARD",
    phone: "+256700000005",
    active: true,
    pinSalt: "seed-1046",
    pinHash: "",
  },
  {
    name: "Ivy Ssebuwufu",
    badgeForceId: "GP-1047",
    role: "GUARD",
    phone: "+256700000006",
    active: true,
    pinSalt: "seed-1047",
    pinHash: "",
  },
  {
    name: "Samuel Namara",
    badgeForceId: "GP-1048",
    role: "GUARD",
    phone: "+256700000007",
    active: true,
    pinSalt: "seed-1048",
    pinHash: "",
  },
  {
    name: "Doreen Kabuuka",
    badgeForceId: "GP-1049",
    role: "GUARD",
    phone: "+256700000008",
    active: false,
    pinSalt: "seed-1049",
    pinHash: "",
  },
];

/** Creates six fictional sites and eight guards. Never overwrites existing data. 
 * Never seeds data when authenticated with a real Supabase account or in production bundles. */
export async function seedDemoData(): Promise<void> {
  if (import.meta.env.PROD) return;
  // B2: Never seed fake demo sites/guards when authenticated with a real Supabase account.
  if (isSupabaseAuthenticated()) return;

  const db = await getDatabase();
  const existingSites = await db.sites.count();
  const existingGuards = await db.guards.count();

  if (existingSites > 0 || existingGuards > 0) {
    return;
  }

  for (const input of SEED_SITES) {
    await createSite(input);
  }
  for (const input of SEED_GUARDS) {
    await createGuard(input);
  }
  await db.meta.put({
    key: SEED_FLAG,
    value: SEED_FLAG_VALUE,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Creates a realistic sample night using the seeded sites/guards.
 * Idempotent: returns 0 if any logs already exist, so it never overwrites
 * real check-ins. Returns the number of sample logs created.
 */
export async function seedSampleLogs(): Promise<number> {
  const sites = await listSites();
  const guards = await listGuards();

  if (sites.length === 0 || guards.length === 0) {
    throw new Error("Seed sites and guards before creating sample logs.");
  }

  const existingCount = await countLogs();
  if (existingCount > 0) {
    return 0;
  }

  const activeSites = sites.filter((site) => site.active);
  const activeGuards = guards.filter((guard) => guard.active);
  if (activeSites.length === 0 || activeGuards.length === 0) {
    throw new Error("No active sites or guards available for sample logs.");
  }

  // Build a realistic night: start at 20:00 Africa/Kampala on the current day,
  // walking backwards so the latest entries are closest to "now".
  const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000;
  const now = new Date();
  const shifted = new Date(now.getTime() + KAMPALA_OFFSET_MS);
  const nightStart = new Date(
    shifted.getFullYear(),
    shifted.getMonth(),
    shifted.getDate(),
    20,
    0,
    0,
  );
  if (shifted.getHours() < 20) {
    nightStart.setHours(nightStart.getHours() - 24);
  }
  const nightStartUtc = new Date(nightStart.getTime() - KAMPALA_OFFSET_MS);

  const markers: CheckInStatus[] = ["ALL_CLEAR", "ALL_CLEAR", "ALL_CLEAR", "INCIDENT", "RELIEF_LATE"];
  let created = 0;

  for (let index = 0; index < 40; index += 1) {
    const site = activeSites[index % activeSites.length];
    const guard = activeGuards[index % activeGuards.length];
    const minutesBack = (index % 6) * 25 + Math.floor(index / 6) * 15;
    const timestamp = new Date(nightStartUtc.getTime() - minutesBack * 60 * 1000);
    const status = markers[index % markers.length];
    const locationMethod: "GPS" | "MANUAL" = index % 5 === 0 ? "MANUAL" : "GPS";

    const input: CheckInInput = {
      siteId: site.id,
      guardId: guard.id,
      timestampUtc: timestamp.toISOString(),
      status,
      locationMethod,
      gps:
        locationMethod === "GPS"
          ? {
              lat: 0.3475 + (index % 10) * 0.0004,
              lng: 32.5825 + (index % 7) * 0.0003,
              accuracyMeters: 8 + (index % 4) * 3,
              capturedAt: timestamp.toISOString(),
            }
          : undefined,
      manualLocation:
        locationMethod === "MANUAL"
          ? { label: "Main gate", note: "Sample night log entry." }
          : undefined,
      notes: status === "ALL_CLEAR" ? undefined : "Sample exception logged for demo purposes.",
      source: index % 10 === 0 ? "MANUAL_CODE" : "QR",
    };

    await createCheckInLog(input);
    created += 1;
  }

  return created;
}

/** Clears every table and the seed flag so the next launch reseeds. */
export async function resetAllData(): Promise<void> {
  const db = await getDatabase();
  const tables = [db.sites, db.guards, db.logs, db.rosterAssignments, db.incidents, db.armouryLogs, db.visitorLogs, db.regions, db.zones, db.meta];
  for (const table of tables) {
    await table.clear();
  }
}

export async function listRegions() {
  const db = await getDatabase();
  return db.regions.toArray();
}

export async function listZones() {
  const db = await getDatabase();
  return db.zones.toArray();
}

export async function listClientContracts() {
  const db = await getDatabase();
  return db.clientContracts.toArray();
}

export async function listClientInvoices() {
  const db = await getDatabase();
  return db.clientInvoices.toArray();
}

export async function listCompanySubscriptions() {
  const db = await getDatabase();
  return db.companySubscriptions.toArray();
}

export async function getDutyOfficer() {
  const db = await getDatabase();
  return db.guards.filter(g => g.role === 'DUTY_OFFICER' && g.active).first();
}

export async function seedExecutiveDemo(): Promise<void> {
  // Strip demo seed data from production bundles and never seed into a real Supabase account.
  if (import.meta.env.PROD) return;
  if (isSupabaseAuthenticated()) return;

  await resetAllData();

  const db = await getDatabase();

  // 1. Regions
  const regCentral = { id: "reg-central", companyId: "comp-1", name: "Central Region" };
  const regWestern = { id: "reg-western", companyId: "comp-1", name: "Western Region" };
  await db.regions.bulkAdd([regCentral, regWestern]);

  // 2. Zones
  const zoneNakawa = { id: "zone-nakawa", companyId: "comp-1", regionId: "reg-central", name: "Nakawa Division" };
  const zoneKololo = { id: "zone-kololo", companyId: "comp-1", regionId: "reg-central", name: "Kololo / Central Division" };
  const zoneMbarara = { id: "zone-mbarara", companyId: "comp-1", regionId: "reg-western", name: "Mbarara District" };
  await db.zones.bulkAdd([zoneNakawa, zoneKololo, zoneMbarara]);
  
  // 3. Realistic Sites
  const s1 = await createSite({
    name: "Ntinda View Apartments",
    clientName: "Ntinda Residents Ltd",
    clientId: "c-ntinda",
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    areaZone: "Ntinda",
    checkInIntervalMinutes: 30,
    gateCode: "1234",
    gateQrPayload: "AP1|1234",
    lat: 0.35, lng: 32.60,
    postType: "ARMED"
  });
  await createSite({
    name: "Kiwatule Trading Center",
    clientName: "Kiwatule Business Assoc",
    clientId: "c-kiwatule",
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    areaZone: "Kiwatule",
    checkInIntervalMinutes: 60,
    gateCode: "5678",
    gateQrPayload: "AP1|5678",
    lat: 0.36, lng: 32.62,
    postType: "UNARMED"
  });
  await createSite({
    name: "Kololo Embassy Row",
    clientName: "Diplomatic Security Group",
    clientId: "c-kololo",
    regionId: "reg-central",
    zoneId: "zone-kololo",
    areaZone: "Kololo",
    checkInIntervalMinutes: 15,
    gateCode: "9999",
    gateQrPayload: "AP1|9999",
    lat: 0.33, lng: 32.59,
    postType: "ARMED"
  });
  await createSite({
    name: "Mbarara High Street Post",
    clientName: "Ankole Commercial Holdings",
    clientId: "c-mbarara",
    regionId: "reg-western",
    zoneId: "zone-mbarara",
    areaZone: "Mbarara District",
    checkInIntervalMinutes: 60,
    gateCode: "8888",
    gateQrPayload: "AP1|8888",
    lat: -0.60, lng: 30.65,
    postType: "ARMED"
  });

  // 4. Guards
  const g1 = await createGuard({
    name: "Musa Okello",
    badgeForceId: "G-101",
    role: "GUARD",
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    policeVettingStatus: "VERIFIED",
    nin: "CM1234567890",
    nssfNumber: "NS123",
    issuedKit: ["Uniform x2", "Boots"]
  });
  // Update PINs with PBKDF2 (1234, 2345, 3456)
  const p1 = await hashGuardPin("1234", "s1");
  await updateGuard(g1.id, { pinHash: p1.pinHash, pinSalt: p1.pinSalt });

  const g2 = await createGuard({
    name: "Grace Akello",
    badgeForceId: "G-102",
    role: "GUARD",
    regionId: "reg-central",
    zoneId: "zone-kololo",
    policeVettingStatus: "EXPIRED",
    nin: "CF0987654321",
    issuedKit: ["Uniform x2"]
  });
  const p2 = await hashGuardPin("2345", "s2");
  await updateGuard(g2.id, { pinHash: p2.pinHash, pinSalt: p2.pinSalt });

  const g3 = await createGuard({
    name: "Brian Mukasa",
    badgeForceId: "G-103",
    role: "MANAGER",
    canPatrol: true,
    regionId: "reg-central",
    zoneId: "zone-nakawa",
    policeVettingStatus: "VERIFIED"
  });
  const p3 = await hashGuardPin("3456", "s3");
  await updateGuard(g3.id, { pinHash: p3.pinHash, pinSalt: p3.pinSalt });

  // 4b. Client Contracts & Invoices
  await db.clientContracts.bulkAdd([
    { id: 'cc-1', clientId: 'c-ntinda', siteId: s1.id, dailyPostValueUgx: 50000, active: true },
  ]);
  await db.clientInvoices.bulkAdd([
    { id: 'inv-1', clientId: 'c-ntinda', amountUgx: 1500000, dueDate: '2026-12-20', status: 'OVERDUE' },
  ]);

  // 5. 1 open armoury issue
  await createArmouryLog({
    guardId: g1.id,
    siteId: s1.id,
    weaponSerial: "UG-AK-9988",
    roundsIssued: 10,
    issuedAtUtc: new Date(Date.now() - 3600000).toISOString(),
    status: 'ISSUED'
  });

  await db.meta.put({
    key: SEED_FLAG,
    value: SEED_FLAG_VALUE,
    updatedAt: new Date().toISOString(),
  });
}

/** Returns the seed flag value, or null when the app has not been seeded yet. */
export async function getSeedFlag(): Promise<AppMetaRecord | undefined> {
  const db = await getDatabase();
  return db.meta.get(SEED_FLAG);
}

export async function getLastVerifiedServerUtc(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.meta.get("askaripulse:lastVerifiedServerUtc");
  return row ? row.value : null;
}

export async function getCompanySubscription(): Promise<CompanySubscription | undefined> {
  const db = await getDatabase();
  // For now, assume there's only one subscription or return the first one.
  return db.companySubscriptions.toCollection().first();
}

export {
  createCheckInLog as createCheckIn,
  createGuard,
  createSite,
  updateGuard,
  updateSite,
  getDatabase,
  initDatabase,
  closeDatabase,
  listLogsBySite,
  listLogsByGuard,
  removeLog,
  removeGuard,
  removeSite,
  getLog,
  listLogs,
  countLogs,
  listSites,
  listGuards,
  listArmouryLogs,
  listIncidents,
  listVisitorLogs,
  listActiveVisitorLogs,
  createVisitorLog,
  signOutVisitor,
  listRosterAssignments,
  publishEvent,
  listPublishedEvents,
  createNotification,
  listNotifications,
  acknowledgeNotification,
  resetAllData as resetAll,
};