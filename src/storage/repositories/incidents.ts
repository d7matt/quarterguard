/**
 * Structured incidents repository.
 */

import { createId, nowIso } from "../../lib/id";
import { getAuthContext } from "../../lib/auth";
import type { StructuredIncident, IncidentInput } from "../../types/domain";
import { getDatabase } from "../db";
import { createObEntry } from "./occurrenceBook";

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
  const clientSafeSummary = (input.clientSafeSummary ?? "").trim();
  const auth = getAuthContext();
  const record: StructuredIncident = {
    incidentId: createId(),
    siteId: input.siteId,
    occurredAtUtc: input.occurredAtUtc,
    lat: typeof input.lat === "number" ? input.lat : null,
    lng: typeof input.lng === "number" ? input.lng : null,
    category: input.category,
    summary: input.summary,
    actionTaken: input.actionTaken,
    clientNotified: input.clientNotified,
    policeObRef: input.policeObRef,
    photoDataUrl: input.photoDataUrl,
    photoUrl: input.photoUrl,
    tags: input.tags && input.tags.length > 0 ? input.tags : undefined,
    clientSafeSummary,
    patrolEventId: input.patrolEventId,
    reportedById: input.reportedById ?? auth?.userId ?? undefined,
    companyId: input.companyId ?? auth?.membership?.companyId ?? undefined,
    schemaVersion: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db.incidents.add(record);

  // V4.3.0: Automatically record a tamper-evident Digital OB entry when an incident is saved.
  try {
    await createObEntry({
      siteId: record.siteId,
      entryType: "INCIDENT",
      recordedById: record.patrolEventId || "supervisor",
      recordedByName: "Incident Reporter",
      summary: `${record.category.replace(/_/g, " ")}: ${record.summary}`,
      occurredAtUtc: record.occurredAtUtc,
    });
  } catch {
    // Non-fatal: OB append must never block incident saving.
  }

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
