/**
 * Guards repository. Every function goes through the Dexie connection in db.ts.
 */

import { createId, nowIso } from "../../lib/id";
import type { Guard, GuardInput } from "../../types/domain";
import { getDatabase } from "../db";

export type GuardChanges = Partial<
  Omit<Guard, "id" | "createdAt" | "schemaVersion">
>;

export async function listGuards(): Promise<Guard[]> {
  const db = await getDatabase();
  return db.guards.toArray();
}

export async function getGuard(id: string): Promise<Guard | undefined> {
  const db = await getDatabase();
  return db.guards.get(id);
}

export async function getDutyOfficer(): Promise<Guard | undefined> {
  const db = await getDatabase();
  return db.guards.filter(g => g.role === 'DUTY_OFFICER' && g.active).first();
}

function validateGuardInput(input: GuardInput): void {
  if (!input.name || !input.name.trim()) throw new Error("Guard name is required.");
  if (!input.badgeForceId || !input.badgeForceId.trim()) throw new Error("Badge/force ID is required.");
}

export async function createGuard(input: GuardInput): Promise<Guard> {
  validateGuardInput(input);
  const db = await getDatabase();
  const existing = await db.guards.where("badgeForceId").equals(input.badgeForceId).first();
  if (existing) throw new Error("Badge/force ID must be unique.");
  const timestamp = nowIso();
  const guard: Guard = {
    ...input,
    active: input.active ?? true,
    id: createId(),
    createdAt: timestamp,
    updatedAt: timestamp,
    schemaVersion: 1,
    pinSalt: "initial",
    pinHash: "",
    policeVettingStatus: input.policeVettingStatus ?? 'PENDING',
    issuedKit: input.issuedKit ?? [],
  };
  await db.guards.add(guard);
  return guard;
}

export async function updateGuard(id: string, changes: GuardChanges): Promise<Guard | undefined> {
  const db = await getDatabase();
  const existing = await db.guards.get(id);
  if (!existing) return undefined;
  if (changes.badgeForceId && changes.badgeForceId !== existing.badgeForceId) {
    const clash = await db.guards.where("badgeForceId").equals(changes.badgeForceId).first();
    if (clash) throw new Error("Badge/force ID must be unique.");
  }
  const updated: Guard = {
    ...existing,
    ...changes,
    id: existing.id,
    createdAt: existing.createdAt,
    schemaVersion: existing.schemaVersion,
    updatedAt: nowIso(),
  };
  await db.guards.put(updated);
  return updated;
}

export async function removeGuard(id: string): Promise<void> {
  const db = await getDatabase();
  await db.guards.delete(id);
}

/**
 * Offboards a guard and records gear clearance (V4 Wave 1).
 * Sets active = false, records offboardedAt + clearance notes, and immediately
 * clears pinHash so separated staff can no longer sign in.
 */
export async function offboardGuard(id: string, clearanceNotes: string): Promise<Guard | undefined> {
  const db = await getDatabase();
  const existing = await db.guards.get(id);
  if (!existing) return undefined;
  const updated: Guard = {
    ...existing,
    active: false,
    offboardedAt: new Date().toISOString(),
    clearanceNotes,
    pinHash: "",
    updatedAt: new Date().toISOString(),
  };
  await db.guards.put(updated);
  return updated;
}

/**
 * Updates a guard's sensitive secrets (PIN hash/salt, NIN, NSSF) via the server RPC
 * `public.set_guard_secrets` so routine guard profile edits never overwrite
 * or blank secrets on the server.
 * Sends the exact PBKDF2-SHA256 format `pbkdf2_sha256$100000$<hex>` matching `verify_guard_pin`.
 */
export async function setGuardSecrets(
  guardId: string,
  secrets: {
    pin?: string;
    pinHash?: string;
    pinSalt?: string;
    nin?: string;
    nssfNumber?: string;
  },
): Promise<{ ok: boolean; error?: string; pinHash?: string; pinSalt?: string }> {
  let pinHash = secrets.pinHash;
  let pinSalt = secrets.pinSalt;
  if (secrets.pin && (!pinHash || !pinSalt)) {
    const { hashGuardPin } = await import("../../lib/pin");
    const hashed = await hashGuardPin(secrets.pin);
    pinHash = hashed.pinHash;
    pinSalt = hashed.pinSalt;
  }

  const { supabase } = await import("../../lib/supabase");
  const { isSupabaseAuthenticated } = await import("../../lib/auth");
  if (!supabase || !isSupabaseAuthenticated()) {
    return { ok: true, pinHash, pinSalt };
  }
  const { error } = await supabase.rpc("set_guard_secrets", {
    p_guard_id: guardId,
    p_pin_hash: pinHash ?? null,
    p_pin_salt: pinSalt ?? null,
    p_nin: secrets.nin ?? null,
    p_nssf_number: secrets.nssfNumber ?? null,
  });
  if (error) {
    return { ok: false, error: error.message || String(error), pinHash, pinSalt };
  }
  return { ok: true, pinHash, pinSalt };
}