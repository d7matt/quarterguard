/**
 * Armoury repository.
 */

import { createId } from "../../lib/id";
import type { ArmouryLog } from "../../types/domain";
import { getDatabase } from "../db";

export async function listArmouryLogs(): Promise<ArmouryLog[]> {
  const db = await getDatabase();
  return db.armouryLogs.orderBy("issuedAtUtc").reverse().toArray();
}

export async function createArmouryLog(input: Omit<ArmouryLog, "id">): Promise<ArmouryLog> {
  const db = await getDatabase();
  const log: ArmouryLog = {
    ...input,
    id: createId(),
  };
  await db.armouryLogs.add(log);
  return log;
}

export async function updateArmouryLog(id: string, changes: Partial<ArmouryLog>): Promise<ArmouryLog | undefined> {
  const db = await getDatabase();
  const existing = await db.armouryLogs.get(id);
  if (!existing) return undefined;
  const updated = { ...existing, ...changes };
  await db.armouryLogs.put(updated);
  return updated;
}

export async function getActiveArmouryLog(guardId: string): Promise<ArmouryLog | undefined> {
  const db = await getDatabase();
  return db.armouryLogs
    .where("guardId")
    .equals(guardId)
    .filter(log => log.status === 'ISSUED' || log.status === 'OVERDUE')
    .first();
}
