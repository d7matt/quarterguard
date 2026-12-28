import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  canAccessCommandSeats,
  canManageCommandSeat,
  canRevokeCommandSeat,
  getAssignableRoles,
  handoverCommandSeat,
  revokeCommandSeat,
} from "./commandSeats";
import { listAuditEvents } from "./audit";
import { getDatabase } from "../storage/db";

describe("V4.6.2 Command Seats & Permission Guardrails", () => {
  beforeEach(async () => {
    localStorage.clear();
    const db = await getDatabase();
    await db.regions.clear();
    await db.zones.clear();
    await db.regions.put({
      id: "reg-kampala",
      companyId: "comp-1",
      name: "Kampala Central",
      regionalManagerName: "Grace Namukasa",
      regionalManagerPhone: "+256701000222",
    });
    await db.zones.put({
      id: "zn-ntinda",
      companyId: "comp-1",
      regionId: "reg-kampala",
      name: "Ntinda / Nakawa",
      managerName: "Old Manager",
      managerPhone: "+256700000001",
    });
  });

  it("MANAGER cannot promote themselves or anyone else to MANAGER, REGIONAL_MANAGER, or DIRECTOR", () => {
    // Cannot promote a supervisor in their own zone to MANAGER, REGIONAL_MANAGER, or DIRECTOR
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(false);
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "REGIONAL_MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(false);
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "DIRECTOR", "reg-kampala", "zn-ntinda"),
    ).toBe(false);

    // Cannot modify another MANAGER (or themselves)
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "MANAGER", "SUPERVISOR", "reg-kampala", "zn-ntinda"),
    ).toBe(false);

    // Can assign SUPERVISOR or DUTY_OFFICER strictly within callerZoneId
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "DUTY_OFFICER", "reg-kampala", "zn-ntinda"),
    ).toBe(true);
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "DUTY_OFFICER", "SUPERVISOR", "reg-kampala", "zn-ntinda"),
    ).toBe(true);
    expect(
      canManageCommandSeat("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "DUTY_OFFICER", "reg-kampala", "zn-kololo"),
    ).toBe(false);

    expect(
      getAssignableRoles("MANAGER", "reg-kampala", "zn-ntinda", "SUPERVISOR", "reg-kampala", "zn-ntinda"),
    ).toEqual(["SUPERVISOR", "DUTY_OFFICER"]);
  });

  it("REGIONAL_MANAGER cannot assign seats outside their own regionId", () => {
    expect(
      canManageCommandSeat("REGIONAL_MANAGER", "reg-kampala", null, "SUPERVISOR", "MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(true);
    expect(
      canManageCommandSeat("REGIONAL_MANAGER", "reg-kampala", null, "SUPERVISOR", "MANAGER", "reg-ent", "zn-namanve"),
    ).toBe(false);
    expect(
      canManageCommandSeat("REGIONAL_MANAGER", "reg-kampala", null, "MANAGER", "REGIONAL_MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(false);
    expect(
      canManageCommandSeat("REGIONAL_MANAGER", "reg-kampala", null, "REGIONAL_MANAGER", "MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(false);
  });

  it("DIRECTOR can assign REGIONAL_MANAGER, MANAGER, SUPERVISOR, DUTY_OFFICER across regions but cannot modify another DIRECTOR", () => {
    expect(
      canManageCommandSeat("DIRECTOR", null, null, "SUPERVISOR", "REGIONAL_MANAGER", "reg-ent", "zn-namanve"),
    ).toBe(true);
    expect(
      canManageCommandSeat("DIRECTOR", null, null, "MANAGER", "MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(true);
    expect(
      canManageCommandSeat("DIRECTOR", null, null, "DIRECTOR", "MANAGER", "reg-kampala", "zn-ntinda"),
    ).toBe(false);
  });

  it("GUARD, CLIENT, SUPERVISOR, and DUTY_OFFICER have zero seat-management permissions", () => {
    for (const role of ["GUARD", "CLIENT", "SUPERVISOR", "DUTY_OFFICER"] as const) {
      expect(canAccessCommandSeats(role)).toBe(false);
      expect(
        canManageCommandSeat(role, "reg-kampala", "zn-ntinda", "DUTY_OFFICER", "SUPERVISOR", "reg-kampala", "zn-ntinda"),
      ).toBe(false);
      expect(canRevokeCommandSeat(role, "reg-kampala", "SUPERVISOR", "reg-kampala")).toBe(false);
    }

    expect(canAccessCommandSeats("DIRECTOR")).toBe(true);
    expect(canAccessCommandSeats("REGIONAL_MANAGER")).toBe(true);
    expect(canAccessCommandSeats("MANAGER")).toBe(true);
  });

  it("promoting a SUPERVISOR to MANAGER updates the target division CC contact phone and logs an audit event", async () => {
    const result = await handoverCommandSeat({
      callerRole: "REGIONAL_MANAGER",
      callerRegionId: "reg-kampala",
      callerZoneId: null,
      callerActor: "grace.namukasa@demo",
      targetUserId: "usr-sup-ntinda",
      targetName: "Samuel Kato",
      targetCurrentRole: "SUPERVISOR",
      targetNewRole: "MANAGER",
      targetRegionId: "reg-kampala",
      targetZoneId: "zn-ntinda",
      contactPhone: "+256 772 888 999",
      reason: "Promoted to Ntinda Division Manager",
      skipRemoteRpc: true,
    });

    expect(result.auditId).toBeTruthy();

    const db = await getDatabase();
    const updatedZone = await db.zones.get("zn-ntinda");
    expect(updatedZone?.managerName).toBe("Samuel Kato");
    expect(updatedZone?.managerPhone).toBe("+256772888999");

    const events = listAuditEvents();
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("ROLE_PROMOTION_HANDOVER");
    expect(events[0].meta).toMatchObject({
      targetUserId: "usr-sup-ntinda",
      previousRole: "SUPERVISOR",
      newRole: "MANAGER",
      zoneId: "zn-ntinda",
      contactPhone: "+256772888999",
    });
  });

  it("logs COMMAND_SEAT_REVOKED when DIRECTOR or REGIONAL_MANAGER revokes a seat", async () => {
    await revokeCommandSeat({
      callerRole: "DIRECTOR",
      callerRegionId: null,
      callerActor: "director@demo",
      targetUserId: "usr-sup-ntinda",
      targetName: "Samuel Kato",
      targetCurrentRole: "SUPERVISOR",
      targetRegionId: "reg-kampala",
      targetZoneId: "zn-ntinda",
      skipRemoteRpc: true,
    });

    const events = listAuditEvents();
    expect(events.some((e) => e.type === "COMMAND_SEAT_REVOKED")).toBe(true);
  });
});
