/**
 * Structured incidents repository.
 */

import { createId, nowIso } from "../../lib/id";
import type { StructuredIncident, IncidentInput } from "../../types/domain";
import { getDatabase } from "../db";

export type IncidentChanges = Partial<Omit<StructuredIncident, "incidentId" | "createdAt" | "schemaVersion">>;

export async function listIncidents(): Promise<StructuredIncident[]> {
  const db = await getDatabase();
  return db.incidents.toArray();
}

export async function getIncident(incidentId: string): Promise<StructuredIncident | undefined> {
  const db = await getDatabase();
  return db.incidents.get(incidentId);
}

export async function createIncident(input: IncidentInput): Promise<StructuredIncident> {
  const db = await getDatabase();
  const timestamp = nowIso();
  const clientSafeSummary = input.clientSafeSummary || `Incident reported at site: ${input.summary.slice(0, 100)}`;
  const record: StructuredIncident = {
    incidentId: createId(),
    siteId: input.siteId,
    occurredAtUtc: input.occurredAtUtc,
    lat: input.lat,
    lng: input.lng,
    category: input.category,
    summary: input.summary,
    actionTaken: input.actionTaken,
    clientNotified: input.clientNotified,
    policeObRef: input.policeObRef,
    photoDataUrl: input.photoDataUrl,
    clientSafeSummary,
    patrolEventId: input.patrolEventId,
    schemaVersion: 1,
    createdAt: timestamp,
  };
  await db.incidents.add(record);
  return record;
}

export async function updateIncident(incidentId: string, changes: IncidentChanges): Promise<StructuredIncident | undefined> {
  const db = await getDatabase();
  const existing = await db.incidents.get(incidentId);
  if (!existing) return undefined;
  const updated: StructuredIncident = {
    ...existing,
    ...changes,
    incidentId: existing.incidentId,
  };
  await db.incidents.put(updated);
  return updated;
}

export async function removeIncident(incidentId: string): Promise<void> {
  const db = await getDatabase();
  await db.incidents.delete(incidentId);
}
