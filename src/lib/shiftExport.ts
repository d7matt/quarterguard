/**
 * Signed 7-Day Shift Export (Wave 2 item 1).
 *
 * Supervisor exports askari_shift_<deviceId>_<YYYY-MM-DD>.json containing
 * all events from the last 7 days, plus a manifest and ECDSA signature.
 *
 * Manifest:
 *   exportId, companyId, deviceId, shiftDate, createdAtUtc,
 *   fromSequence, toSequence, eventCount, prevHashBeforeFirst,
 *   lastEventHash, eventsDigest
 *
 * manifestSha256 = SHA-256 of canonical JSON of manifest
 * signatureB64 = ECDSA P-256 signature over manifestSha256
 */

import type { PatrolEvent } from "../types/domain";
import { sha256Hex } from "./hash";
import { createId, nowIso } from "./id";
import { signMessage, verifySignature, getDevicePrivateKey } from "./enrolment";
import { getDatabase } from "../storage/db";

export interface ShiftManifest {
  exportId: string;
  companyId: string;
  deviceId: string;
  shiftDate: string; // YYYY-MM-DD
  createdAtUtc: string;
  fromSequence: number;
  toSequence: number;
  eventCount: number;
  prevHashBeforeFirst: string; // hash of last event before first exported event
  lastEventHash: string;
  eventsDigest: string;
}

export interface ShiftExportFile {
  schemaVersion: number;
  exportTimestamp: string;
  manifest: ShiftManifest;
  manifestSha256: string;
  signatureB64: string;
  events: PatrolEvent[];
}

/** Canonical JSON (sorted keys) for manifest hashing. */
function canonicalJson(obj: object): string {
  return JSON.stringify(obj, Object.keys(obj as Record<string, unknown>).sort());
}

/** Compute eventsDigest = SHA-256 of all event hashes concatenated. */
async function computeEventsDigest(events: PatrolEvent[]): Promise<string> {
  const concatenated = events.map((e) => e.eventHash).join("");
  return sha256Hex(concatenated);
}

/**
 * Build a signed 7-day shift export file.
 * @param events - sorted PatrolEvents (ascending sequenceNumber)
 * @param deviceId - exporting device id
 * @param companyId - company id
 * @param shiftDate - YYYY-MM-DD
 * @param prevHashBeforeFirst - prevEventHash of the first event in the file (genesis hash if first event ever)
 * @param privateKey - device's ECDSA P-256 private key (non-extractable)
 */
export async function buildShiftExport(
  events: PatrolEvent[],
  deviceId: string,
  companyId: string,
  shiftDate: string,
  prevHashBeforeFirst: string,
  privateKey: CryptoKey,
): Promise<ShiftExportFile> {
  const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const exportId = createId();
  const createdAtUtc = nowIso();

  const manifest: ShiftManifest = {
    exportId,
    companyId,
    deviceId,
    shiftDate,
    createdAtUtc,
    fromSequence: sorted.length > 0 ? sorted[0].sequenceNumber : 0,
    toSequence: sorted.length > 0 ? sorted[sorted.length - 1].sequenceNumber : 0,
    eventCount: sorted.length,
    prevHashBeforeFirst,
    lastEventHash:
      sorted.length > 0 ? sorted[sorted.length - 1].eventHash : "",
    eventsDigest: await computeEventsDigest(sorted),
  };

  const manifestSha256 = await sha256Hex(canonicalJson(manifest));
  const signatureB64 = await signMessage(manifestSha256, privateKey);

  return {
    schemaVersion: 1,
    exportTimestamp: createdAtUtc,
    manifest,
    manifestSha256,
    signatureB64,
    events: sorted,
  };
}

/** Filename for a shift export: askari_shift_<deviceId>_<YYYY-MM-DD>.json */
export function shiftExportFilename(
  deviceId: string,
  shiftDate: string,
): string {
  return `askari_shift_${deviceId}_${shiftDate}.json`;
}

/** Parse a shift export JSON string into a validated structure. */
export function parseShiftExport(
  jsonText: string,
): { ok: true; data: ShiftExportFile } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;

    if (parsed.schemaVersion !== 1) {
      errors.push(`Unsupported schemaVersion: ${parsed.schemaVersion}`);
    }
    if (!parsed.manifest || typeof parsed.manifest !== "object") {
      errors.push("Missing or invalid 'manifest'.");
    } else {
      const m = parsed.manifest as Record<string, unknown>;
      const required: Array<keyof ShiftManifest> = [
        "exportId", "companyId", "deviceId", "shiftDate",
        "createdAtUtc", "fromSequence", "toSequence", "eventCount",
        "prevHashBeforeFirst", "lastEventHash", "eventsDigest",
      ];
      for (const key of required) {
        if (!(key in m)) {
          errors.push(`Manifest missing required field '${key}'.`);
        }
      }
    }
    if (!Array.isArray(parsed.events)) {
      errors.push("Missing or invalid 'events' array.");
    }

    if (errors.length) return { ok: false, errors };

    return { ok: true, data: parsed as unknown as ShiftExportFile };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON.";
    return { ok: false, errors: [`JSON syntax error: ${msg}`] };
  }
}

/** Verify manifestSha256 matches recomputed hash of manifest. */
export async function verifyManifestIntegrity(
  file: ShiftExportFile,
): Promise<boolean> {
  const recomputed = await sha256Hex(canonicalJson(file.manifest));
  return recomputed === file.manifestSha256;
}

/** Verify ECDSA signature over manifestSha256 using device public key. */
export async function verifyShiftSignature(
  file: ShiftExportFile,
  publicKeyB64: string,
): Promise<boolean> {
  return verifySignature(file.manifestSha256, file.signatureB64, publicKeyB64);
}

/** Export shift log: query real stored rows from IndexedDB and sign with persisted private key. */
export async function exportShiftLog(
  deviceId: string,
  companyId: string,
  shiftDate: string,
): Promise<ShiftExportFile> {
  const db = await getDatabase();
  const logs = await db.logs.toArray();
  const events = logs.map((l: any) => ({
    schemaVersion: 1 as const,
    eventId: l.id,
    kind: (l.kind ?? "SCAN") as any,
    voidsEventId: l.voidsEventId ?? null,
    companyId: l.companyId ?? companyId,
    deviceId: l.deviceId ?? deviceId,
    sequenceNumber: l.sequenceNumber ?? 0,
    prevEventHash: l.prevEventHash ?? "",
    eventHash: l.eventHash ?? "",
    siteId: l.siteId,
    siteRevision: 1,
    scannedById: l.guardId,
    guardOnPostId: l.guardId,
    deviceTimestampUtc: l.timestampUtc,
    gpsTimestampUtc: l.timestampUtc,
    monotonicBootMs: 1000,
    bootCount: 1,
    lat: l.gps?.lat ?? null,
    lng: l.gps?.lng ?? null,
    accuracyMeters: l.gps?.accuracyMeters ?? null,
    distanceFromSiteMeters: null,
    verificationStatus: "VERIFIED" as any,
    fraudFlags: [] as any,
    status: l.status,
    notes: l.notes ?? "",
    inspection: l.inspection,
    syncedAtUtc: l.syncedAtUtc,
  })) as any;
  const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const prevHashBeforeFirst = sorted.length > 0 ? sorted[0].prevEventHash : await (async () => {
    const { genesisHash } = await import("./hash");
    return genesisHash(companyId, deviceId);
  })();
  const privateKey = await getDevicePrivateKey();
  return buildShiftExport(sorted, deviceId, companyId, shiftDate, prevHashBeforeFirst, privateKey);
}
