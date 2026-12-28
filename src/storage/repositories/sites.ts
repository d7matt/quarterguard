/**
 * Sites repository. Every function goes through the Dexie connection in db.ts,
 * so the UI never touches IndexedDB directly.
 */

import { createId, nowIso } from "../../lib/id";
import type { Site, SiteInput } from "../../types/domain";
import { getDatabase } from "../db";

export type SiteChanges = Partial<
  Omit<Site, "id" | "createdAt" | "schemaVersion">
>;

function validateSiteInput(input: SiteInput): void {
  if (!input.name || !input.name.trim()) throw new Error("Site name is required.");
  if (!input.clientName || !input.clientName.trim()) throw new Error("Client name is required.");
  if (!input.areaZone || !input.areaZone.trim()) throw new Error("Area/zone is required.");
  if (
    typeof input.checkInIntervalMinutes !== "number" ||
    input.checkInIntervalMinutes < 5 ||
    input.checkInIntervalMinutes > 1440
  ) {
    throw new Error("Check-in interval must be between 5 and 1440 minutes.");
  }
  if (!input.gateCode || !input.gateCode.trim()) throw new Error("Gate code is required.");
  if (!input.gateQrPayload || !input.gateQrPayload.trim()) throw new Error("QR payload is required.");
}

export async function listSites(): Promise<Site[]> {
  const db = await getDatabase();
  return db.sites.toArray();
}

export async function getSite(id: string): Promise<Site | undefined> {
  const db = await getDatabase();
  return db.sites.get(id);
}

export async function createSite(input: SiteInput): Promise<Site> {
  validateSiteInput(input);
  const db = await getDatabase();
  const existing = await db.sites.where("gateCode").equals(input.gateCode).first();
  if (existing) throw new Error("Gate code must be unique.");
  const timestamp = nowIso();
  const site: Site = {
    ...input,
    active: input.active ?? true,
    id: createId(),
    createdAt: timestamp,
    updatedAt: timestamp,
    schemaVersion: 1,
    revision: 1,
    geofenceRadiusMeters: input.geofenceRadiusMeters ?? 75,
    shiftStart: input.shiftStart ?? "18:00",
    shiftEnd: input.shiftEnd ?? "06:00",
    expectedIntervalMinutes: input.expectedIntervalMinutes ?? 240,
    postType: input.postType ?? "UNARMED",
    assignedWeaponSerial: input.assignedWeaponSerial,
    assignedRounds: input.assignedRounds,
    dayShiftStart: input.dayShiftStart ?? "06:00",
    nightShiftStart: input.nightShiftStart ?? "18:00",
    monthlyRateUgx: input.monthlyRateUgx ?? 0,
    monthlyGuardWageCostUgx: input.monthlyGuardWageCostUgx ?? 350000,
    monthlyKitOverheadUgx: input.monthlyKitOverheadUgx ?? 35000,
  };
  await db.sites.add(site);
  return site;
}

export async function updateSite(id: string, changes: SiteChanges): Promise<Site | undefined> {
  const db = await getDatabase();
  const existing = await db.sites.get(id);
  if (!existing) return undefined;
  if (changes.gateCode && changes.gateCode !== existing.gateCode) {
    const clash = await db.sites.where("gateCode").equals(changes.gateCode).first();
    if (clash) throw new Error("Gate code must be unique.");
  }
  const updated: Site = {
    ...existing,
    ...changes,
    id: existing.id,
    createdAt: existing.createdAt,
    schemaVersion: existing.schemaVersion,
    updatedAt: nowIso(),
  };
  await db.sites.put(updated);
  return updated;
}

export async function removeSite(id: string): Promise<void> {
  const db = await getDatabase();
  await db.sites.delete(id);
}