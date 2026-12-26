/**
 * Roster assignments repository.
 */

import { createId, nowIso } from "../../lib/id";
import type { RosterAssignment, RosterInput } from "../../types/domain";
import { getDatabase } from "../db";

export type RosterChanges = Partial<Omit<RosterAssignment, "id" | "createdAt" | "schemaVersion">>;

export async function listRosterAssignments(): Promise<RosterAssignment[]> {
  const db = await getDatabase();
  return db.rosterAssignments.toArray();
}

export async function getRosterAssignment(id: string): Promise<RosterAssignment | undefined> {
  const db = await getDatabase();
  return db.rosterAssignments.get(id);
}

export async function createRosterAssignment(input: RosterInput): Promise<RosterAssignment> {
  const db = await getDatabase();
  const timestamp = nowIso();
  const record: RosterAssignment = {
    id: createId(),
    siteId: input.siteId,
    shiftDate: input.shiftDate,
    shiftType: input.shiftType,
    assignedGuardId: input.assignedGuardId,
    standbyGuardId: input.standbyGuardId,
    status: input.status ?? 'SCHEDULED',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  await db.rosterAssignments.add(record);
  return record;
}

export async function updateRosterAssignment(id: string, changes: RosterChanges): Promise<RosterAssignment | undefined> {
  const db = await getDatabase();
  const existing = await db.rosterAssignments.get(id);
  if (!existing) return undefined;
  const updated: RosterAssignment = {
    ...existing,
    ...changes,
    id: existing.id,
    updatedAt: nowIso(),
  };
  await db.rosterAssignments.put(updated);
  return updated;
}

export async function removeRosterAssignment(id: string): Promise<void> {
  const db = await getDatabase();
  await db.rosterAssignments.delete(id);
}
