import { createId, nowIso } from "../../lib/id";
import type { ExtraGuardRequest, GuardSpecialization } from "../../types/domain";
import { getDatabase } from "../db";

export async function listExtraGuardRequests(): Promise<ExtraGuardRequest[]> {
  const db = await getDatabase();
  return db.extraGuardRequests.toArray();
}

export async function createExtraGuardRequest(input: {
  clientId: string;
  siteId: string;
  specialization: GuardSpecialization;
  numGuards: number;
  startDate: string;
  durationHours: number;
  estimatedCostUgx: number;
}): Promise<ExtraGuardRequest> {
  const db = await getDatabase();
  const req: ExtraGuardRequest = {
    id: createId(),
    clientId: input.clientId,
    siteId: input.siteId,
    specialization: input.specialization,
    numGuards: input.numGuards,
    startDate: input.startDate,
    durationHours: input.durationHours,
    estimatedCostUgx: input.estimatedCostUgx,
    status: 'PENDING',
    createdAtUtc: nowIso(),
    syncedAtUtc: null,
  };
  await db.extraGuardRequests.add(req);
  return req;
}

export async function updateExtraGuardRequestStatus(id: string, status: ExtraGuardRequest['status']): Promise<void> {
  const db = await getDatabase();
  await db.extraGuardRequests.update(id, { status });
}
