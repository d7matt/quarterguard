import { nowIso } from "../../lib/id";
import { getDatabase } from "../db";
import type { LeaveRequest } from "../../types/domain";

export async function listLeaveRequests(): Promise<LeaveRequest[]> {
  const db = await getDatabase();
  return db.leaveRequests.toArray();
}

export async function saveLeaveRequest(request: LeaveRequest): Promise<void> {
  const db = await getDatabase();
  await db.leaveRequests.put(request);
}

export async function updateLeaveRequest(id: string, updates: Partial<LeaveRequest>): Promise<void> {
  const db = await getDatabase();
  await db.leaveRequests.update(id, {
    ...updates,
    updatedAt: nowIso(),
    syncedAtUtc: undefined,
  });
}
