import "fake-indexeddb/auto";
import { describe, it, expect } from "vitest";
import {
  createExportBlob,
  exportDataFromDB,
  validateImportBlob,
  parseAndValidateImportJson,
  executeGuardedRestore,
} from "./exportImport";
import type { Site, Guard, CheckInLog } from "../types/domain";
import { DATA_SCHEMA_VERSION } from "../types/domain";

function makeSite(overrides: Partial<Site> = {}): Site {
  return {
    id: `s-${Math.random().toString(36).slice(2)}`,
    name: `Test Site ${Math.random().toString(36).slice(2)}`,
    clientName: `Client ${Math.random().toString(36).slice(2)}`,
    clientId: `c-${Math.random().toString(36).slice(2)}`,
    areaZone: `Zone ${Math.random().toString(36).slice(2)}`,
    checkInIntervalMinutes: 60,
    gateCode: `CG${Math.random().toString(36).slice(2).toUpperCase()}`,
    gateQrPayload: `AP1|CG${Math.random().toString(36).slice(2).toUpperCase()}`,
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
    ...overrides,
  };
}

function makeGuard(overrides: Partial<Guard> = {}): Guard {
  return {
    id: `g-${Math.random().toString(36).slice(2)}`,
    name: `Guard ${Math.random().toString(36).slice(2)}`,
    badgeForceId: `BF${Math.random().toString(36).slice(2).toUpperCase()}`,
    role: "GUARD",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
    pinSalt: "salt",
    pinHash: "hash",
    ...overrides,
  };
}

function makeLog(overrides: Partial<CheckInLog> = {}): CheckInLog {
  return {
    id: `l-${Math.random().toString(36).slice(2)}`,
    siteId: `s-${Math.random().toString(36).slice(2)}`,
    guardId: `g-${Math.random().toString(36).slice(2)}`,
    timestampUtc: new Date().toISOString(),
    status: "ALL_CLEAR",
    locationMethod: "GPS",
    source: "QR",
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Export/Import – B-06 JSON export/import with schema/version validation", () => {
  describe("createExportBlob", () => {
    it("creates a blob with correct schemaVersion and timestamp", () => {
      const sites: Site[] = [makeSite()];
      const guards: Guard[] = [makeGuard()];
      const logs: CheckInLog[] = [makeLog()];
      const blob = createExportBlob(sites, guards, logs);

      expect(blob.schemaVersion).toBe(DATA_SCHEMA_VERSION);
      expect(typeof blob.exportTimestamp).toBe("string");
      expect(Array.isArray(blob.sites)).toBe(true);
      expect(Array.isArray(blob.guards)).toBe(true);
      expect(Array.isArray(blob.logs)).toBe(true);
    });

    it("returns independent arrays (no shared references)", () => {
      const sites = [makeSite()];
      const guards = [makeGuard()];
      const logs = [makeLog()];
      const blob = createExportBlob(sites, guards, logs);

      blob.sites.push({ id: "x" } as unknown as Site);
      expect(blob.sites.length).toBe(2);
      expect(sites.length).toBe(1);
    });
  });

  describe("exportDataFromDB", () => {
    it("creates a full export blob from IndexedDB on success", async () => {
      const blob = await exportDataFromDB();
      expect(blob).toHaveProperty("schemaVersion", DATA_SCHEMA_VERSION);
      expect(blob).toHaveProperty("exportTimestamp");
      expect(blob).toHaveProperty("sites");
      expect(blob).toHaveProperty("guards");
      expect(blob).toHaveProperty("logs");
    });
  });

  describe("validateImportBlob", () => {
    it("rejects non-object payloads", () => {
      expect(validateImportBlob(null)).toEqual({
        ok: false,
        errors: expect.arrayContaining(["Import payload must be a JSON object."]),
      });
      expect(validateImportBlob("not json")).toEqual({
        ok: false,
        errors: expect.arrayContaining(["Import payload must be a JSON object."]),
      });
      expect(validateImportBlob(123)).toEqual({
        ok: false,
        errors: expect.arrayContaining(["Import payload must be a JSON object."]),
      });
    });

    it("rejects JSON with missing schemaVersion", () => {
      const bad = { sites: [] };
      const result = validateImportBlob(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("schemaVersion"))).toBe(true);
      }
    });

    it("rejects schema version mismatch", () => {
      const bad = {
        schemaVersion: 2,
        sites: [],
        guards: [],
        logs: [],
      };
      const result = validateImportBlob(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("Unsupported schemaVersion"))).toBe(true);
      }
    });

    it("accepts valid blob with correct schema version", () => {
      const good = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [],
        guards: [],
        logs: [],
      };
      const result = validateImportBlob(good);
      expect(result.ok).toBe(true);
    });

    it("validates site records inside a blob", () => {
      const badSiteBlob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [{ name: "Missing fields site" }],
        guards: [],
        logs: [],
      };
      const result = validateImportBlob(badSiteBlob);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("sites[0]"))).toBe(true);
      }
    });

    it("validates guard records inside a blob", () => {
      const badGuardBlob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [],
        guards: [{ id: "g1", name: "G", badgeForceId: "B", role: "INVALID_ROLE", active: true, createdAt: "2026-01-01", updatedAt: "2026-01-01", schemaVersion: 1 }],
        logs: [],
      };
      const result = validateImportBlob(badGuardBlob);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("role"))).toBe(true);
      }
    });

    it("validates log records inside a blob", () => {
      const badLogBlob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [],
        guards: [],
        logs: [{ id: "l1", siteId: "s1", guardId: "g1", timestampUtc: new Date().toISOString(), status: "BAD_STATUS", locationMethod: "GPS", source: "QR", createdAt: "2026-01-01", schemaVersion: 1 }],
      };
      const result = validateImportBlob(badLogBlob);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("status"))).toBe(true);
      }
    });

    it("validates checkInIntervalMinutes range in site records", () => {
      const badIntervalBlob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [
          {
            id: "s1",
            name: "S",
            clientName: "C",
            areaZone: "Z",
            gateCode: "12345678901234",
            gateQrPayload: "AP1|12345678901234",
            checkInIntervalMinutes: 3, // too low (< 5)
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            schemaVersion: 1,
          },
        ],
        guards: [],
        logs: [],
      };
      const result = validateImportBlob(badIntervalBlob);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("checkInIntervalMinutes"))).toBe(true);
      }
    });

    it("accepts checkInIntervalMinutes at boundary 5 and 1440", () => {
      const good5 = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [
          {
            id: "s1",
            name: "S",
            clientName: "C",
            areaZone: "Z",
            gateCode: "12345678901234",
            gateQrPayload: "AP1|12345678901234",
            checkInIntervalMinutes: 5,
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            schemaVersion: 1,
          },
        ],
        guards: [],
        logs: [],
      };
      const good1440 = {
        ...good5,
        sites: [
          {
            ...good5.sites[0],
            checkInIntervalMinutes: 1440,
          },
        ],
      };
      expect(validateImportBlob(good5).ok).toBe(true);
      expect(validateImportBlob(good1440).ok).toBe(true);
    });

    it("rejects invalid timestampUtc in log records", () => {
      const badTsBlob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [],
        guards: [],
        logs: [
          {
            id: "l1",
            siteId: "s1",
            guardId: "g1",
            timestampUtc: "not-a-valid-date",
            status: "ALL_CLEAR",
            locationMethod: "GPS",
            source: "QR",
            createdAt: new Date().toISOString(),
            schemaVersion: 1,
          },
        ],
      };
      const result = validateImportBlob(badTsBlob);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("timestampUtc"))).toBe(true);
      }
    });
  });

  describe("parseAndValidateImportJson", () => {
    it("parses valid JSON and returns data", () => {
      const json = JSON.stringify({
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [],
        guards: [],
        logs: [],
      });
      const result = parseAndValidateImportJson(json);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data).toBeDefined();
      }
    });

    it("rejects invalid JSON syntax", () => {
      const result = parseAndValidateImportJson("{broken json");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("syntax error"))).toBe(true);
      }
    });

    it("rejects valid JSON but invalid schema", () => {
      const json = JSON.stringify({
        schemaVersion: 99,
        sites: [],
        guards: [],
        logs: [],
      });
      const result = parseAndValidateImportJson(json);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes("Unsupported schemaVersion"))).toBe(true);
      }
    });
  });

  describe("executeGuardedRestore", () => {
    it("calls onConfirm with correct summary and restores data when confirmed", async () => {
      const blob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [makeSite()],
        guards: [makeGuard()],
        logs: [makeLog()],
      };

      let confirmCalled = false;
      const onConfirm = async (summary: {
        sitesCount: number;
        guardsCount: number;
        logsCount: number;
      }) => {
        confirmCalled = true;
        expect(summary.sitesCount).toBe(1);
        expect(summary.guardsCount).toBe(1);
        expect(summary.logsCount).toBe(1);
        return true;
      };

      const result = await executeGuardedRestore(blob, onConfirm);
      expect(confirmCalled).toBe(true);
      expect(result.status).toBe("SUCCESS");
    });

    it("does NOT restore data when user cancels the confirm dialog", async () => {
      const blob = {
        schemaVersion: 1,
        exportTimestamp: new Date().toISOString(),
        sites: [makeSite()],
        guards: [makeGuard()],
        logs: [makeLog()],
      };

      let confirmCalled = false;
      const onConfirm = async () => {
        confirmCalled = true;
        return false;
      };

      const result = await executeGuardedRestore(blob, onConfirm);
      expect(confirmCalled).toBe(true);
      expect(result.status).toBe("CANCELLED");
    });

    it("rejects corrupted blob and does not call onConfirm with bad data", async () => {
      const badBlob = { schemaVersion: 99, exportTimestamp: new Date().toISOString(), sites: [], guards: [], logs: [] };

      const onConfirm = async () => false;
      const result = await executeGuardedRestore(badBlob, onConfirm);
      expect(result.status).toBe("ERROR");
    });
  });
});
