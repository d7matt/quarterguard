/**
 * Pure permission validation and command seat handover helpers (V4.6.2).
 *
 * Keeps role promotions, territory CC contact updates, and seat revocations
 * guarded by strict hierarchy rules before calling Supabase RPCs or Dexie.
 */

import { logAuditEvent } from "./audit";
import type { Role } from "./auth";
import { supabase } from "./supabase";
import { getDatabase } from "../storage/db";

export type CommandSeatRole =
  | "REGIONAL_MANAGER"
  | "MANAGER"
  | "SUPERVISOR"
  | "DUTY_OFFICER";

export const COMMAND_SEAT_ROLES: CommandSeatRole[] = [
  "REGIONAL_MANAGER",
  "MANAGER",
  "SUPERVISOR",
  "DUTY_OFFICER",
];

export const SEAT_MANAGER_ROLES: Role[] = [
  "DIRECTOR",
  "REGIONAL_MANAGER",
  "MANAGER",
];

export interface CommandSeatMember {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  regionId: string | null;
  zoneId: string | null;
  isActive: boolean;
}

export interface HandoverCommandSeatInput {
  callerRole: Role;
  callerRegionId: string | null;
  callerZoneId: string | null;
  callerActor?: string;
  targetUserId: string;
  targetName: string;
  targetCurrentRole: Role;
  targetNewRole: Role;
  targetRegionId: string | null;
  targetZoneId: string | null;
  contactPhone: string;
  reason?: string;
  /** Optional flag so callers/tests can skip remote RPC when working offline or in demo mode. */
  skipRemoteRpc?: boolean;
}

export interface RevokeCommandSeatInput {
  callerRole: Role;
  callerRegionId: string | null;
  callerActor?: string;
  targetUserId: string;
  targetName: string;
  targetCurrentRole: Role;
  targetRegionId: string | null;
  targetZoneId: string | null;
  reason?: string;
  skipRemoteRpc?: boolean;
}

const DIRECTOR_ASSIGNABLE = new Set<Role>([
  "REGIONAL_MANAGER",
  "MANAGER",
  "SUPERVISOR",
  "DUTY_OFFICER",
]);

const REGIONAL_MANAGER_ASSIGNABLE = new Set<Role>([
  "MANAGER",
  "SUPERVISOR",
  "DUTY_OFFICER",
]);

const MANAGER_ASSIGNABLE = new Set<Role>([
  "SUPERVISOR",
  "DUTY_OFFICER",
]);

export function roleLabel(role: Role): string {
  switch (role) {
    case "DIRECTOR":
      return "Director";
    case "REGIONAL_MANAGER":
      return "Regional Manager";
    case "MANAGER":
      return "Division Manager";
    case "SUPERVISOR":
      return "Supervisor";
    case "DUTY_OFFICER":
      return "Duty Officer";
    case "ARMOURY":
      return "Armoury";
    case "OPS_MANAGER":
      return "Ops Manager";
    case "GUARD":
      return "Guard";
    case "CLIENT":
      return "Client";
  }
}

/** True when the signed-in role is allowed to see the Command Seats & Roles tab. */
export function canAccessCommandSeats(role: Role | undefined | null): boolean {
  if (!role) return false;
  return SEAT_MANAGER_ROLES.includes(role);
}

/**
 * Pure permission check for promoting or handing over a command seat.
 *
 * Rules:
 * - DIRECTOR: can assign REGIONAL_MANAGER, MANAGER, SUPERVISOR, DUTY_OFFICER across any region/zone (cannot modify another DIRECTOR).
 * - REGIONAL_MANAGER: can assign MANAGER, SUPERVISOR, DUTY_OFFICER strictly within callerRegionId (cannot assign REGIONAL_MANAGER or DIRECTOR).
 * - MANAGER: can assign SUPERVISOR or DUTY_OFFICER strictly within callerZoneId (cannot promote to MANAGER or REGIONAL_MANAGER).
 * - SUPERVISOR, DUTY_OFFICER, GUARD, CLIENT (and other roles): strictly false.
 */
export function canManageCommandSeat(
  callerRole: Role,
  callerRegionId: string | null,
  callerZoneId: string | null,
  targetCurrentRole: Role,
  targetNewRole: Role,
  targetRegionId: string | null,
  targetZoneId: string | null,
): boolean {
  if (callerRole === "DIRECTOR") {
    if (targetCurrentRole === "DIRECTOR") return false;
    return DIRECTOR_ASSIGNABLE.has(targetNewRole);
  }

  if (callerRole === "REGIONAL_MANAGER") {
    if (!callerRegionId || !targetRegionId) return false;
    if (targetRegionId !== callerRegionId) return false;
    if (targetCurrentRole === "DIRECTOR" || targetCurrentRole === "REGIONAL_MANAGER") {
      return false;
    }
    return REGIONAL_MANAGER_ASSIGNABLE.has(targetNewRole);
  }

  if (callerRole === "MANAGER") {
    if (!callerZoneId || !targetZoneId) return false;
    if (targetZoneId !== callerZoneId) return false;
    if (
      targetCurrentRole === "DIRECTOR" ||
      targetCurrentRole === "REGIONAL_MANAGER" ||
      targetCurrentRole === "MANAGER"
    ) {
      return false;
    }
    return MANAGER_ASSIGNABLE.has(targetNewRole);
  }

  return false;
}

/** Returns only the target roles this caller is allowed to assign for the selected seat. */
export function getAssignableRoles(
  callerRole: Role,
  callerRegionId: string | null,
  callerZoneId: string | null,
  targetCurrentRole: Role,
  targetRegionId: string | null,
  targetZoneId: string | null,
): CommandSeatRole[] {
  return COMMAND_SEAT_ROLES.filter((candidateRole) =>
    canManageCommandSeat(
      callerRole,
      callerRegionId,
      callerZoneId,
      targetCurrentRole,
      candidateRole,
      targetRegionId,
      targetZoneId,
    ),
  );
}

/** Only DIRECTOR and REGIONAL_MANAGER can revoke a command seat / offboard staff. */
export function canRevokeCommandSeat(
  callerRole: Role,
  callerRegionId: string | null,
  targetCurrentRole: Role,
  targetRegionId: string | null,
): boolean {
  if (callerRole === "DIRECTOR") {
    return targetCurrentRole !== "DIRECTOR";
  }
  if (callerRole === "REGIONAL_MANAGER") {
    if (!callerRegionId || !targetRegionId || targetRegionId !== callerRegionId) {
      return false;
    }
    return REGIONAL_MANAGER_ASSIGNABLE.has(targetCurrentRole);
  }
  return false;
}

/**
 * Updates local Dexie region/zone manager contact fields so territory CC routing
 * reflects a command seat handover immediately (even before the next full sync).
 */
export async function applyTerritoryContactUpdate(params: {
  role: Role;
  regionId: string | null;
  zoneId: string | null;
  managerName: string;
  managerPhone: string;
}): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const cleanPhone = params.managerPhone.trim().replace(/\s+/g, "");
  const cleanName = params.managerName.trim();

  if (params.role === "MANAGER" && params.zoneId) {
    await db.zones.update(params.zoneId, {
      managerName: cleanName,
      managerPhone: cleanPhone,
      updatedAt: now,
    });
  } else if (params.role === "REGIONAL_MANAGER" && params.regionId) {
    await db.regions.update(params.regionId, {
      regionalManagerName: cleanName,
      regionalManagerPhone: cleanPhone,
      updatedAt: now,
    });
  }
}

/**
 * Promotes or hands over a command seat, refreshes the local territory CC contact,
 * and records a ROLE_PROMOTION_HANDOVER audit event.
 */
export async function handoverCommandSeat(
  input: HandoverCommandSeatInput,
): Promise<{ syncedRemote: boolean; auditId: string }> {
  const allowed = canManageCommandSeat(
    input.callerRole,
    input.callerRegionId,
    input.callerZoneId,
    input.targetCurrentRole,
    input.targetNewRole,
    input.targetRegionId,
    input.targetZoneId,
  );
  if (!allowed) {
    throw new Error("Permission denied: you cannot assign this role or territory seat.");
  }

  let syncedRemote = false;
  if (!input.skipRemoteRpc && supabase) {
    const { error } = await supabase.rpc("assign_command_seat", {
      p_target_user_id: input.targetUserId,
      p_new_role: input.targetNewRole,
      p_region_id: input.targetRegionId,
      p_zone_id: input.targetZoneId,
      p_contact_phone: input.contactPhone.trim().replace(/\s+/g, ""),
      p_contact_name: input.targetName.trim(),
    });
    if (error) {
      throw new Error(error.message || "Failed to assign command seat.");
    }
    syncedRemote = true;
  }

  await applyTerritoryContactUpdate({
    role: input.targetNewRole,
    regionId: input.targetRegionId,
    zoneId: input.targetZoneId,
    managerName: input.targetName,
    managerPhone: input.contactPhone,
  });

  const audit = logAuditEvent("ROLE_PROMOTION_HANDOVER", {
    actor: input.callerActor,
    reason: input.reason ?? `Handed over ${roleLabel(input.targetNewRole)} seat`,
    meta: {
      targetUserId: input.targetUserId,
      targetName: input.targetName,
      previousRole: input.targetCurrentRole,
      newRole: input.targetNewRole,
      regionId: input.targetRegionId,
      zoneId: input.targetZoneId,
      contactPhone: input.contactPhone.trim().replace(/\s+/g, ""),
      syncedRemote,
    },
  });

  return { syncedRemote, auditId: audit.id };
}

/**
 * Revokes a staff member's command seat (sets is_active = false on the backend)
 * and logs a COMMAND_SEAT_REVOKED audit event.
 */
export async function revokeCommandSeat(
  input: RevokeCommandSeatInput,
): Promise<{ syncedRemote: boolean; auditId: string }> {
  const allowed = canRevokeCommandSeat(
    input.callerRole,
    input.callerRegionId,
    input.targetCurrentRole,
    input.targetRegionId,
  );
  if (!allowed) {
    throw new Error("Permission denied: only Directors and Regional Managers can revoke seats.");
  }

  let syncedRemote = false;
  if (!input.skipRemoteRpc && supabase) {
    const { error } = await supabase.rpc("revoke_command_seat", {
      p_target_user_id: input.targetUserId,
      p_reason: input.reason ?? "Seat revoked via Command Seats & Roles",
    });
    if (error) {
      throw new Error(error.message || "Failed to revoke command seat.");
    }
    syncedRemote = true;
  }

  const audit = logAuditEvent("COMMAND_SEAT_REVOKED", {
    actor: input.callerActor,
    reason: input.reason ?? "Command seat revoked / staff offboarded",
    meta: {
      targetUserId: input.targetUserId,
      targetName: input.targetName,
      previousRole: input.targetCurrentRole,
      regionId: input.targetRegionId,
      zoneId: input.targetZoneId,
      syncedRemote,
    },
  });

  return { syncedRemote, auditId: audit.id };
}
