/**
 * Visitor & delivery gate log repository (Resident-Safe: host phone masked).
 */

import { createId, nowIso } from "../../lib/id";
import type { VisitorLog } from "../../types/domain";
import { getDatabase } from "../db";

export async function listVisitorLogs(): Promise<VisitorLog[]> {
  const db = await getDatabase();
  return db.visitorLogs.toArray();
}

export async function listActiveVisitorLogs(siteId?: string): Promise<VisitorLog[]> {
  const db = await getDatabase();
  const all = await db.visitorLogs.toArray();
  const filtered = siteId ? all.filter((v) => v.siteId === siteId) : all;
  return filtered.filter((v) => !v.timeOutUtc);
}

export async function createVisitorLog(input: {
  siteId: string;
  visitorName: string;
  idNumberOrPlate: string;
  visitType: "VISITOR" | "DELIVERY" | "CONTRACTOR";
  hostUnitOrDept: string;
  hostPhoneMasked: string;
  timeInUtc: string;
  approvedByHost: boolean;
}): Promise<VisitorLog> {
  const db = await getDatabase();
  const record: VisitorLog = {
    id: createId(),
    siteId: input.siteId,
    visitorName: input.visitorName,
    idNumberOrPlate: input.idNumberOrPlate,
    visitType: input.visitType,
    hostUnitOrDept: input.hostUnitOrDept,
    hostPhoneMasked: input.hostPhoneMasked,
    timeInUtc: input.timeInUtc,
    timeOutUtc: undefined,
    approvedByHost: input.approvedByHost,
    overstayFlagged: false,
  };
  await db.visitorLogs.add(record);
  return record;
}

export async function signOutVisitor(id: string): Promise<VisitorLog | undefined> {
  const db = await getDatabase();
  const existing = await db.visitorLogs.get(id);
  if (!existing) return undefined;
  const now = nowIso();
  const updated: VisitorLog = {
    ...existing,
    timeOutUtc: now,
    overstayFlagged: false,
    updatedAt: now,
    syncedAtUtc: undefined,
  };
  await db.visitorLogs.put(updated);
  return updated;
}

export async function deleteVisitorLog(id: string): Promise<void> {
  const db = await getDatabase();
  await db.visitorLogs.delete(id);
}
