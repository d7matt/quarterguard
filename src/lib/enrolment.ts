/**
 * AskariPulse Device Enrolment (Wave 2 item 1).
 *
 * Manager phone generates companyId and exports askari_setup.json.
 * Supervisor phone imports askari_setup.json, generates deviceId +
 * non-extractable ECDSA P-256 keypair in IndexedDB, and displays
 * APENROL|<deviceId>|<publicKeyB64> as a QR payload for the Manager to scan.
 *
 * Key security rule: never trust a key inside an export file on its own —
 * the Manager must pin the key in person after scanning the APENROL QR.
 */

import type { Guard, Site } from "../types/domain";
import { nowIso } from "./id";

export interface AskariSetupExport {
  schemaVersion: number;
  exportTimestamp: string;
  companyName: string;
  companyId: string;
  sites: Site[];
  guards: Guard[];
}

/** Manager: export askari_setup.json with company, active sites and guards (secrets stripped). */
export function exportAskariSetup(
  companyName: string,
  companyId: string,
  sites: Site[],
  guards: Guard[],
): AskariSetupExport {
  return {
    schemaVersion: 1,
    exportTimestamp: nowIso(),
    companyName,
    companyId,
    sites: [...sites].filter((s) => s.active),
    guards: [...guards]
      .filter((g) => g.active)
      .map(({ pinHash: _pinHash, pinSalt: _pinSalt, ...rest }) => rest as Guard),
  };
}

export interface ApEnrolPayload {
  deviceId: string;
  publicKeyB64: string;
}

/** Parse APENROL|<deviceId>|<publicKeyB64> QR payload. */
export function parseApEnrol(qrPayload: string): ApEnrolPayload | null {
  const trimmed = qrPayload.trim();
  if (!trimmed.startsWith("APENROL|")) return null;
  const parts = trimmed.slice("APENROL|".length).split("|");
  if (parts.length !== 2) return null;
  const [deviceId, publicKeyB64] = parts;
  if (!deviceId || !publicKeyB64) return null;
  return { deviceId, publicKeyB64 };
}

/** Serialise a DeviceMetadata record for IndexedDB storage. */
export interface StoredDeviceMetadata {
  deviceId: string;
  installedAt: string;
  companyId: string;
  label: string;
  publicKeyB64: string;
  appVersion: string;
  privateKeyRef: string; // IndexedDB key ref for the non-extractable private key
}

import { getOrCreateDeviceKeypair } from "./deviceKeystore";

/** Generate (or reuse) the persistent ECDSA P-256 keypair stored in IndexedDB. */
export async function generateDeviceKeypair(): Promise<{
  publicKeyB64: string;
  privateKeyRef: string;
}> {
  const { publicKeyB64 } = await getOrCreateDeviceKeypair();
  return { publicKeyB64, privateKeyRef: "zamu-device-keypair" };
}

/** Load the persisted device private key (always the same keypair). */
export async function getDevicePrivateKey(): Promise<CryptoKey> {
  const { privateKey } = await getOrCreateDeviceKeypair();
  return privateKey;
}

/** Get the enrolled public key base64. */
export async function getDevicePublicKeyB64(): Promise<string> {
  const { publicKeyB64 } = await getOrCreateDeviceKeypair();
  return publicKeyB64;
}

/** Sign a message string with the device's private key. Returns base64url signature. */
export async function signMessage(
  message: string,
  privateKey: CryptoKey,
): Promise<string> {
  const data = new TextEncoder().encode(message);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privateKey,
    data,
  );
  return btoa(String.fromCharCode(...Array.from(new Uint8Array(signature))));
}

/** Verify an ECDSA signature over a message string using a public key (SPKI base64url). */
export async function verifySignature(
  message: string,
  signatureB64: string,
  publicKeyB64: string,
): Promise<boolean> {
  try {
    const publicKeyDer = Uint8Array.from(
      atob(publicKeyB64),
      (c) => c.charCodeAt(0),
    );
    const publicKey = await crypto.subtle.importKey(
      "spki",
      publicKeyDer,
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["verify"],
    );
    const data = new TextEncoder().encode(message);
    const sig = Uint8Array.from(
      atob(signatureB64),
      (c) => c.charCodeAt(0),
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: { name: "SHA-256" } },
      publicKey,
      sig,
      data,
    );
  } catch {
    return false;
  }
}

/** Key name used in IndexedDB meta table to store device metadata. */
const DEVICE_META_KEY = "device-metadata";

/** Persist device metadata + private key ref in IndexedDB meta table. */
export async function saveDeviceMetadata(
  metadata: StoredDeviceMetadata,
): Promise<void> {
  const db = await (await import("../storage/db")).getDatabase();
  await db.meta.put({
    key: DEVICE_META_KEY,
    value: JSON.stringify(metadata),
    updatedAt: nowIso(),
  });
}

/** Load persisted device metadata from IndexedDB meta table. */
export async function loadDeviceMetadata(): Promise<StoredDeviceMetadata | null> {
  const db = await (await import("../storage/db")).getDatabase();
  const record = await db.meta.get(DEVICE_META_KEY);
  if (!record) return null;
  try {
    return JSON.parse(record.value) as StoredDeviceMetadata;
  } catch {
    return null;
  }
}

/** Key name for pinned device keys (Manager side). */
const PINNED_DEVICES_KEY = "pinned-devices";

export interface PinnedDevice {
  deviceId: string;
  companyId: string;
  publicKeyB64: string;
  pinnedAt: string;
}

/** Manager pins a supervisor device key in person (scanned APENROL QR). */
export async function pinDeviceKey(
  deviceId: string,
  companyId: string,
  publicKeyB64: string,
): Promise<void> {
  const db = await (await import("../storage/db")).getDatabase();
  const record = await db.meta.get(PINNED_DEVICES_KEY);
  const pinned: PinnedDevice[] = record
    ? (JSON.parse(record.value) as PinnedDevice[])
    : [];
  // Replace or append
  const existing = pinned.findIndex((d) => d.deviceId === deviceId);
  const entry: PinnedDevice = { deviceId, companyId, publicKeyB64, pinnedAt: nowIso() };
  if (existing >= 0) {
    pinned[existing] = entry;
  } else {
    pinned.push(entry);
  }
  await db.meta.put({
    key: PINNED_DEVICES_KEY,
    value: JSON.stringify(pinned),
    updatedAt: nowIso(),
  });
}

/** Get all pinned device keys (Manager side). */
export async function listPinnedDevices(): Promise<PinnedDevice[]> {
  const db = await (await import("../storage/db")).getDatabase();
  const record = await db.meta.get(PINNED_DEVICES_KEY);
  if (!record) return [];
  try {
    return JSON.parse(record.value) as PinnedDevice[];
  } catch {
    return [];
  }
}

/** Check whether a deviceId + publicKeyB64 is pinned by the Manager. */
export async function isDevicePinned(
  deviceId: string,
  publicKeyB64: string,
): Promise<boolean> {
  const pinned = await listPinnedDevices();
  return pinned.some((d) => d.deviceId === deviceId && d.publicKeyB64 === publicKeyB64);
}

/** Serialize AskariSetupExport to JSON string. */
export function serializeAskariSetup(exportData: AskariSetupExport): string {
  return JSON.stringify(exportData, null, 2);
}

/** Deserialize askari_setup.json from string. */
export function deserializeAskariSetup(
  jsonText: string,
): { ok: true; data: AskariSetupExport } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed.companyId || typeof parsed.companyId !== "string") {
      errors.push("Missing or invalid 'companyId'.");
    }
    if (!parsed.companyName || typeof parsed.companyName !== "string") {
      errors.push("Missing or invalid 'companyName'.");
    }
    if (!Array.isArray(parsed.sites)) {
      errors.push("Missing or invalid 'sites' array.");
    }
    if (!Array.isArray(parsed.guards)) {
      errors.push("Missing or invalid 'guards' array.");
    }
    if (errors.length) return { ok: false, errors };
    return {
      ok: true,
      data: parsed as unknown as AskariSetupExport,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON.";
    return { ok: false, errors: [`JSON syntax error: ${msg}`] };
  }
}

/**
 * Restore sites and guards from an askari_setup.json backup string.
 * Preserves any existing local guard pinHash/pinSalt secrets when merging.
 */
export async function importAskariSetup(
  jsonText: string,
): Promise<
  | { ok: true; companyName: string; sitesImported: number; guardsImported: number }
  | { ok: false; errors: string[] }
> {
  const parsed = deserializeAskariSetup(jsonText);
  if (!parsed.ok) return parsed;

  const db = await (await import("../storage/db")).getDatabase();
  const { sites, guards, companyName } = parsed.data;

  if (sites.length > 0) {
    await db.sites.bulkPut(sites);
  }

  if (guards.length > 0) {
    const existingGuards = await db.guards.toArray();
    const existingById = new Map(existingGuards.map((g) => [g.id, g]));
    const mergedGuards: Guard[] = guards.map((incoming) => {
      const existing = existingById.get(incoming.id);
      if (!existing) return incoming;
      return {
        ...incoming,
        pinHash: incoming.pinHash ?? existing.pinHash,
        pinSalt: incoming.pinSalt ?? existing.pinSalt,
      };
    });
    await db.guards.bulkPut(mergedGuards);
  }

  return {
    ok: true,
    companyName,
    sitesImported: sites.length,
    guardsImported: guards.length,
  };
}
