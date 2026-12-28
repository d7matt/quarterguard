/**
 * Vitest unit tests for Wave 2 Item 1 — Device Enrolment, Signed 7-Day Shift Export,
 * and Multi-Phone Merge.
 *
 * Covers: tampered event (EVENT_ALTERED), deleted middle event,
 * recomputed hash (BAD_SIGNATURE / MANIFEST_ALTERED), duplicate file import (0 added),
 * and out-of-order file import.
 */

import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import type { PatrolEvent } from "../types/domain";
import {
  exportAskariSetup,
  parseApEnrol,
  serializeAskariSetup,
  deserializeAskariSetup,
} from "./enrolment";
import {
  buildShiftExport,
  parseShiftExport,
  shiftExportFilename,
  verifyManifestIntegrity,
  verifyShiftSignature,
  type ShiftExportFile,
} from "./shiftExport";
import {
  mergeShiftFiles,
  type MergeFlag,
} from "./shiftMerge";
import { sha256Hex, genesisHash } from "./hash";

let deviceId: string;
let companyId: string;

// ---------------------------------------------------------------------------
// Test keypair (extractable, for test signing only)
// ---------------------------------------------------------------------------

async function makeTestKeypair(): Promise<{ privateKey: CryptoKey; publicKeyB64: string }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true, // extractable for tests
    ["sign", "verify"],
  );
  const exported = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  const publicKeyB64 = btoa(
    String.fromCharCode(...Array.from(new Uint8Array(exported))),
  );
  return { privateKey: keyPair.privateKey, publicKeyB64 };
}

// ---------------------------------------------------------------------------
// Event fixture helpers
// ---------------------------------------------------------------------------

const BASE_EVENT: Omit<PatrolEvent, "eventId" | "sequenceNumber" | "eventHash" | "prevEventHash"> = {
  schemaVersion: 1,
  kind: "SCAN",
  voidsEventId: null,
  companyId: "comp-1",
  deviceId: "dev-1",
  siteId: "site-1",
  siteRevision: 1,
  scannedById: "guard-1",
  guardOnPostId: "guard-1",
  deviceTimestampUtc: "2026-12-25T18:00:00.000Z",
  gpsTimestampUtc: "2026-12-25T18:00:00.000Z",
  monotonicBootMs: 1000,
  bootCount: 1,
  lat: 0.3475,
  lng: 32.5825,
  accuracyMeters: 10,
  distanceFromSiteMeters: 5,
  verificationStatus: "VERIFIED",
  fraudFlags: [],
  status: "ALL_CLEAR",
  notes: "",
};

function makeEvent(overrides: Partial<PatrolEvent> = {}): PatrolEvent {
  const id = overrides.eventId ?? `evt-${Math.random().toString(36).slice(2, 10)}`;
  const seq = overrides.sequenceNumber ?? 1;
  const base: PatrolEvent = {
    ...BASE_EVENT,
    ...overrides,
    eventId: id,
    sequenceNumber: seq,
    prevEventHash: overrides.prevEventHash ?? "genesis-placeholder",
    companyId: overrides.companyId ?? BASE_EVENT.companyId,
    deviceId: overrides.deviceId ?? BASE_EVENT.deviceId,
    eventHash: overrides.eventHash ?? "placeholder-hash",
  };
  return base;
}

async function computeEventHash(event: Omit<PatrolEvent, "eventHash">): Promise<string> {
  const fields = [
    event.eventId,
    event.kind,
    event.voidsEventId ?? "",
    event.companyId,
    event.deviceId,
    event.sequenceNumber,
    event.prevEventHash,
    event.siteId,
    event.siteRevision,
    event.scannedById,
    event.guardOnPostId ?? "",
    event.deviceTimestampUtc,
    event.gpsTimestampUtc ?? "",
    event.monotonicBootMs,
    event.bootCount,
    event.lat ?? "",
    event.lng ?? "",
    event.accuracyMeters ?? "",
    event.distanceFromSiteMeters ?? "",
    event.verificationStatus,
    event.status,
    event.notes,
    event.inspection?.guardStatus ?? "",
    event.inspection?.uniformAndNameTagOk ?? "",
    event.inspection?.obSigned ?? "",
    event.inspection?.weaponChecked ?? "",
    event.inspection?.weaponSerialMatched ?? "",
    event.inspection?.countedRounds ?? "",
    event.inspection?.weaponCondition ?? "",
    event.inspection?.incomingGuardId ?? "",
    event.inspection?.outgoingGuardId ?? "",
    event.inspection?.photoEvidenceDataUrl ?? "",
  ];
  return sha256Hex(fields.map((f) => String(f ?? "")).join("|"));
}

async function buildSignedEvents(
  count: number,
  startSeq: number,
  prevHash: string,
): Promise<PatrolEvent[]> {
  const events: PatrolEvent[] = [];
  let prev = prevHash;
  for (let i = 0; i < count; i += 1) {
    const seq = startSeq + i;
    const event = makeEvent({
      eventId: `evt-${seq}`,
      sequenceNumber: seq,
      prevEventHash: prev,
    });
    const eventHash = await computeEventHash(event);
    events.push({ ...event, eventHash });
    prev = eventHash;
  }
  return events;
}

async function makeShiftFile(
  events: PatrolEvent[],
  privateKey: CryptoKey,
  prevHashBeforeFirst: string,
): Promise<ShiftExportFile> {
  return buildShiftExport(
    events,
    "dev-1",
    "comp-1",
    "2026-12-25",
    prevHashBeforeFirst,
    privateKey,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  deviceId = "dev-1";
  companyId = "comp-1";
});

describe("AskariSetup export / import", () => {
  it("exports askari_setup.json with company, active sites and guards", () => {
    const sites = [
      {
        id: "s1", name: "Site 1", clientName: "Client A", clientId: "c1", areaZone: "Zone",
        checkInIntervalMinutes: 60, gateCode: "ABC123", gateQrPayload: "AP1|ABC123",
        active: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        schemaVersion: 1, revision: 1, lat: 0.3475, lng: 32.5825, geofenceRadiusMeters: 75,
        shiftStart: "18:00", shiftEnd: "06:00", expectedIntervalMinutes: 240,
      },
    ];
    const guards = [
      {
        id: "g1", name: "Guard 1", badgeForceId: "GP-1", role: "GUARD" as const,
        active: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        schemaVersion: 1, pinSalt: "salt", pinHash: "hash",
      },
    ];

    const setup = exportAskariSetup("Acme Ltd", "comp-1", sites, guards);
    expect(setup.companyId).toBe("comp-1");
    expect(setup.companyName).toBe("Acme Ltd");
    expect(setup.sites).toHaveLength(1);
    expect(setup.guards).toHaveLength(1);
    expect(setup.schemaVersion).toBe(1);
    expect(setup.guards[0].pinHash).toBeUndefined();
    expect(setup.guards[0].pinSalt).toBeUndefined();
  });

  it("serializes and deserializes askari_setup.json", () => {
    const setup = exportAskariSetup("Acme Ltd", "comp-1", [], []);
    const json = serializeAskariSetup(setup);
    const parsed = deserializeAskariSetup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.companyId).toBe("comp-1");
      expect(parsed.data.schemaVersion).toBe(1);
    }
  });

  it("rejects invalid askari_setup.json", () => {
    const parsed = deserializeAskariSetup("{ not valid json");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors.length).toBeGreaterThan(0);
    }
  });
});

describe("APENROL QR parsing", () => {
  it("parses APENROL|<deviceId>|<publicKeyB64>", () => {
    const payload = `APENROL|dev-123|some-base64-key`;
    const parsed = parseApEnrol(payload);
    expect(parsed).not.toBeNull();
    if (parsed) {
      expect(parsed.deviceId).toBe("dev-123");
      expect(parsed.publicKeyB64).toBe("some-base64-key");
    }
  });

  it("rejects non-APENROL payloads", () => {
    expect(parseApEnrol("AP1|GATECODE")).toBeNull();
    expect(parseApEnrol("APENROL|missing")).toBeNull();
    expect(parseApEnrol("")).toBeNull();
  });
});

describe("Signed 7-day shift export", () => {
  it("builds a valid shift export with manifest and signature", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(3, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));

    expect(file.schemaVersion).toBe(1);
    expect(file.manifest.deviceId).toBe(deviceId);
    expect(file.manifest.companyId).toBe(companyId);
    expect(file.manifest.eventCount).toBe(3);
    expect(file.manifest.fromSequence).toBe(1);
    expect(file.manifest.toSequence).toBe(3);
    expect(file.manifest.lastEventHash).toBe(events[2].eventHash);
    expect(file.events).toHaveLength(3);
    expect(file.signatureB64).toBeTruthy();
    expect(file.manifestSha256).toBeTruthy();
  });

  it("generates correct filename", () => {
    const name = shiftExportFilename("dev-1", "2026-12-25");
    expect(name).toBe("askari_shift_dev-1_2026-12-25.json");
  });

  it("parses a valid shift export", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(2, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const json = JSON.stringify(file);
    const parsed = parseShiftExport(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.manifest.eventCount).toBe(2);
    } else {
      throw new Error(`Parse failed: ${parsed.errors.join(", ")}`);
    }
  });

  it("rejects shift export with wrong schemaVersion", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(1, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const tampered = { ...file, schemaVersion: 99 };
    const json = JSON.stringify(tampered);
    const parsed = parseShiftExport(json);
    expect(parsed.ok).toBe(false);
  });

  it("verifies manifest integrity", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(2, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const ok = await verifyManifestIntegrity(file);
    expect(ok).toBe(true);
  });

  it("detects manifest tampering (MANIFEST_ALTERED)", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(2, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const tampered = {
      ...file,
      manifest: { ...file.manifest, eventCount: 999 },
    };
    const ok = await verifyManifestIntegrity(tampered);
    expect(ok).toBe(false);
  });

  it("verifies ECDSA signature", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events = await buildSignedEvents(2, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const ok = await verifyShiftSignature(file, publicKeyB64);
    expect(ok).toBe(true);
  });

  it("rejects bad signature (BAD_SIGNATURE)", async () => {
    const { privateKey } = await makeTestKeypair();
    const events = await buildSignedEvents(2, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const tampered = { ...file, signatureB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" };
    const wrongKeypair = await makeTestKeypair();
    const ok = await verifyShiftSignature(tampered, wrongKeypair.publicKeyB64);
    expect(ok).toBe(false);
  });
});

describe("Multi-phone merge", () => {
  it("accepts a valid shift file and adds events", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events = await buildSignedEvents(3, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const pinnedKeys = new Map([[deviceId, publicKeyB64]]);
    const sites = new Map<string, any>([["site-1", { lat: 0.3475, lng: 32.5825, geofenceRadiusMeters: 75 }]]);

    const summary = await mergeShiftFiles(
      [{ fileName: "shift.json", data: file }],
      pinnedKeys,
      [],
      sites,
      (did) => genesisHash(companyId, did),
    );

    expect(summary.acceptedFiles).toBe(1);
    expect(summary.rejectedFiles).toBe(0);
    expect(summary.totalEventsAdded).toBe(3);
  });

  it("tampered event triggers EVENT_ALTERED and file is quarantined", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events = await buildSignedEvents(3, 1, await genesisHash(companyId, deviceId));
    // Tamper with one event's notes (which changes its eventHash)
    events[1].notes = "tampered";
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const pinnedKeys = new Map([[deviceId, publicKeyB64]]);
    const sites = new Map<string, any>([]);

    const summary = await mergeShiftFiles(
      [{ fileName: "tampered.json", data: file }],
      pinnedKeys,
      [],
      sites,
      (did) => genesisHash(companyId, did),
    );

    expect(summary.rejectedFiles).toBe(1);
    expect(summary.totalEventsAdded).toBe(0);
    expect(summary.allFlags).toContain("EVENT_ALTERED" as MergeFlag);
  });

  it("deleted middle event triggers CHAIN_BROKEN (gap in sequence)", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events = await buildSignedEvents(5, 1, await genesisHash(companyId, deviceId));
    // Delete the middle event (seq 3) → [1,2,4,5] creates a gap
    const remaining = events.filter((e) => e.sequenceNumber !== 3);
    const file = await makeShiftFile(remaining, privateKey, await genesisHash(companyId, deviceId));
    const pinnedKeys = new Map([[deviceId, publicKeyB64]]);
    const sites = new Map<string, any>([]);

    const summary = await mergeShiftFiles(
      [{ fileName: "deleted.json", data: file }],
      pinnedKeys,
      [],
      sites,
      (did) => genesisHash(companyId, did),
    );

    expect(summary.rejectedFiles).toBe(1);
    expect(summary.totalEventsAdded).toBe(0);
    expect(summary.allFlags).toContain("CHAIN_BROKEN" as MergeFlag);
    expect(summary.sequenceGaps.length).toBeGreaterThan(0);
  });

  it("duplicate file import adds 0 events", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events = await buildSignedEvents(3, 1, await genesisHash(companyId, deviceId));
    const file = await makeShiftFile(events, privateKey, await genesisHash(companyId, deviceId));
    const pinnedKeys = new Map([[deviceId, publicKeyB64]]);
    const sites = new Map<string, any>([]);

    const knownEvents = events;
    const summary = await mergeShiftFiles(
      [{ fileName: "shift.json", data: file }],
      pinnedKeys,
      knownEvents,
      sites,
      (did) => genesisHash(companyId, did),
    );
    expect(summary.totalEventsAdded).toBe(0);
    expect(summary.totalEventsSkipped).toBe(3);
  });

  it("out-of-order file import triggers HISTORY_REWRITTEN", async () => {
    const { privateKey, publicKeyB64 } = await makeTestKeypair();
    const events1 = await buildSignedEvents(3, 1, await genesisHash(companyId, deviceId));
    const file1 = await makeShiftFile(events1, privateKey, await genesisHash(companyId, deviceId));

    // Second file with a NEW event (different eventId) but a sequence number that goes backwards.
    // file1 has seq 1-3 (maxSeq=3). file2 has seq 2 (new eventId, but seq <= maxSeq → HISTORY_REWRITTEN)
    // plus seq 4 (new, in order after seq 2... but seq 2 triggers the flag).
    const newEvent2: PatrolEvent = {
      ...events1[1],
      eventId: "evt-new-2",
      sequenceNumber: 2,
      prevEventHash: events1[1].prevEventHash,
    };
    const newEvent4: PatrolEvent = {
      ...events1[1],
      eventId: "evt-new-4",
      sequenceNumber: 4,
      prevEventHash: events1[2].eventHash,
    };

    // Recompute hashes for these new events
    const recompute = async (e: PatrolEvent, prevHash: string): Promise<PatrolEvent> => {
      const withHash: PatrolEvent = { ...e, prevEventHash: prevHash };
      const fields = [
        withHash.eventId, withHash.kind, withHash.voidsEventId ?? "",
        withHash.companyId, withHash.deviceId, withHash.sequenceNumber,
        withHash.prevEventHash, withHash.siteId, withHash.siteRevision,
        withHash.scannedById, withHash.guardOnPostId ?? "",
        withHash.deviceTimestampUtc, withHash.gpsTimestampUtc ?? "",
        withHash.monotonicBootMs, withHash.bootCount,
        withHash.lat ?? "", withHash.lng ?? "",
        withHash.accuracyMeters ?? "", withHash.distanceFromSiteMeters ?? "",
        withHash.verificationStatus, withHash.status, withHash.notes,
        withHash.inspection?.guardStatus ?? "",
        withHash.inspection?.uniformAndNameTagOk ?? "",
        withHash.inspection?.obSigned ?? "",
        withHash.inspection?.weaponChecked ?? "",
        withHash.inspection?.weaponSerialMatched ?? "",
        withHash.inspection?.countedRounds ?? "",
        withHash.inspection?.weaponCondition ?? "",
        withHash.inspection?.incomingGuardId ?? "",
        withHash.inspection?.outgoingGuardId ?? "",
        withHash.inspection?.photoEvidenceDataUrl ?? "",
      ];
      const eventHash = await sha256Hex(fields.map((f) => String(f ?? "")).join("|"));
      return { ...withHash, eventHash };
    };

    const r2 = await recompute(newEvent2, newEvent2.prevEventHash);
    const r4 = await recompute(newEvent4, newEvent4.prevEventHash);

    // File2 has seq 2 then seq 4 (out of order relative to file1's maxSeq=3)
    const file2 = await makeShiftFile([r2, r4], privateKey, events1[2].eventHash);

    const pinnedKeys = new Map([[deviceId, publicKeyB64]]);
    const sites = new Map<string, any>([]);

    const summary = await mergeShiftFiles(
      [{ fileName: "first.json", data: file1 }, { fileName: "second.json", data: file2 }],
      pinnedKeys,
      [],
      sites,
      (did) => genesisHash(companyId, did),
    );

    // File1 accepted, file2 rejected (seq 2 <= maxSeq 3 → history rewritten)
    expect(summary.acceptedFiles).toBe(1);
    expect(summary.rejectedFiles).toBe(1);
    expect(summary.allFlags).toContain("HISTORY_REWRITTEN" as MergeFlag);
  });
});


import "fake-indexeddb/auto";
// @vitest-environment node
import { getDatabase } from "../storage/db";
import { createCheckInLog } from "../storage/repositories/logs";
import { exportShiftLog, verifyShiftSignature as verifyShiftSignature2 } from "./shiftExport";
import { getDevicePublicKeyB64 } from "./enrolment";

describe("Integration: PatrolEvent export and signature", () => {
  it("creates a PatrolEvent, exports shift log, verifies signature", async () => {
    const db = await getDatabase();
    await db.logs.clear();
    await createCheckInLog({
      siteId: "site-1",
      guardId: "guard-1",
      timestampUtc: new Date().toISOString(),
      status: "ALL_CLEAR",
      locationMethod: "GPS",
      gps: { lat: 0.3475, lng: 32.5825, accuracyMeters: 10 },
      notes: "",
      source: "SCAN",
      companyId: "comp-1",
      deviceId: "dev-1",
    } as any);
    const file = await exportShiftLog("dev-1", "comp-1", "2026-12-25");
    const pub = await getDevicePublicKeyB64();
    const ok = await verifyShiftSignature2(file, pub);
    expect(ok).toBe(true);
    expect(file.events.length).toBeGreaterThan(0);
  });
});
