import { getDatabase } from "../db";
import { nowIso } from "../../lib/id";
import type { PayStatement } from "../../types/domain";

export async function listPayStatements(guardId: string): Promise<PayStatement[]> {
  const db = await getDatabase();
  return db.payStatements.where("guardId").equals(guardId).toArray();
}

export async function listAllPayStatements(): Promise<PayStatement[]> {
  const db = await getDatabase();
  return db.payStatements.toArray();
}

export async function savePayStatement(statement: PayStatement): Promise<void> {
  const db = await getDatabase();
  await db.payStatements.put({
    ...statement,
    updatedAt: nowIso(),
    syncedAtUtc: undefined,
  });
}

export async function acknowledgePayStatement(
  id: string,
  timestampUtc: string,
  syncedAtUtc?: string,
): Promise<void> {
  const db = await getDatabase();
  await db.payStatements.update(id, {
    acknowledgedAtUtc: timestampUtc,
    updatedAt: timestampUtc,
    syncedAtUtc,
  });
}
