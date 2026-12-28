/**
 * Repository for Securitas-style Facility Care Checklists (V4.4.0).
 */

import { createId, nowIso } from "../../lib/id";
import type { FacilityCheck, FacilityCheckInput } from "../../types/domain";
import { getDatabase } from "../db";

export async function listFacilityChecks(siteId?: string): Promise<FacilityCheck[]> {
  const db = await getDatabase();
  const rows = siteId
    ? await db.facilityChecks.where("siteId").equals(siteId).toArray()
    : await db.facilityChecks.toArray();
  return rows.sort((a, b) => b.checkedAtUtc.localeCompare(a.checkedAtUtc));
}

export async function listClientFacilityChecks(clientId: string): Promise<FacilityCheck[]> {
  const db = await getDatabase();
  const rows = await db.facilityChecks.where("clientId").equals(clientId).toArray();
  return rows
    .filter((c) => c.publishedToClient)
    .sort((a, b) => b.checkedAtUtc.localeCompare(a.checkedAtUtc));
}

export async function createFacilityCheck(input: FacilityCheckInput): Promise<FacilityCheck> {
  if (!input.siteId) throw new Error("Site is required for a facility check.");

  const db = await getDatabase();
  const check: FacilityCheck = {
    id: createId(),
    siteId: input.siteId,
    siteName: input.siteName,
    clientId: input.clientId,
    checkedById: input.checkedById,
    checkedByName: input.checkedByName,
    generatorFuelOk: Boolean(input.generatorFuelOk),
    perimeterLightsOk: Boolean(input.perimeterLightsOk),
    fireExtinguisherOk: Boolean(input.fireExtinguisherOk),
    waterTankOk: Boolean(input.waterTankOk),
    gateLocksOk: Boolean(input.gateLocksOk),
    maintenanceNote: (input.maintenanceNote ?? "").trim(),
    publishedToClient: Boolean(input.publishedToClient),
    checkedAtUtc: input.checkedAtUtc ?? nowIso(),
    syncedAtUtc: null,
  };

  await db.facilityChecks.add(check);
  return check;
}

export async function setFacilityCheckPublished(id: string, publishedToClient: boolean): Promise<void> {
  const db = await getDatabase();
  await db.facilityChecks.update(id, { publishedToClient, syncedAtUtc: null });
}
