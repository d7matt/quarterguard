import { createId, nowIso } from "../../lib/id";
import type { GuardCommendation } from "../../types/domain";
import { getDatabase } from "../db";

export async function listGuardCommendations(): Promise<GuardCommendation[]> {
  const db = await getDatabase();
  return db.guardCommendations.toArray();
}

export async function listCommendationsForGuard(guardId: string): Promise<GuardCommendation[]> {
  const db = await getDatabase();
  return db.guardCommendations.where("guardId").equals(guardId).toArray();
}

export async function createGuardCommendation(input: {
  clientId: string;
  guardId: string;
  rating: number;
  badgeTag: string;
  comment: string;
}): Promise<GuardCommendation> {
  const db = await getDatabase();
  const comm: GuardCommendation = {
    id: createId(),
    clientId: input.clientId,
    guardId: input.guardId,
    rating: input.rating,
    badgeTag: input.badgeTag,
    comment: input.comment,
    createdAtUtc: nowIso(),
    syncedAtUtc: null,
  };
  await db.guardCommendations.add(comm);
  return comm;
}
