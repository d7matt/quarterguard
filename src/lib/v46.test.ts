import { describe, expect, it } from "vitest";
import { computeResponseSla, formatSlaBadgeLabel } from "./rapidResponse";
import { checkK9DeploymentEligibility, K9_INELIGIBLE_BANNER } from "./k9";
import {
  toRemoteRapidResponse,
  fromRemoteRapidResponse,
  toRemoteK9Unit,
  fromRemoteK9Unit,
} from "../storage/cloudMapping";
import type { K9Unit, RapidResponseDispatch } from "../types/domain";

const COMPANY_UUID = "11111111-1111-1111-1111-111111111111";
const SITE_UUID = "22222222-2222-2222-2222-222222222222";
const CLIENT_UUID = "33333333-3333-3333-3333-333333333333";
const HANDLER_UUID = "44444444-4444-4444-4444-444444444444";

describe("V4.6.0 Rapid Response SLA calculation", () => {
  it("marks slaMet true when arrived within 15 minutes", () => {
    const result = computeResponseSla(
      "2026-12-28T10:00:00.000Z",
      "2026-12-28T10:11:00.000Z",
      15,
    );
    expect(result.responseMinutes).toBe(11);
    expect(result.slaMet).toBe(true);
    expect(
      formatSlaBadgeLabel({
        responseMinutes: result.responseMinutes,
        slaMet: result.slaMet,
        targetSlaMinutes: 15,
      }),
    ).toBe("SLA MET · 11m / 15m");
  });

  it("marks slaMet true at exactly the target SLA boundary (15m)", () => {
    const result = computeResponseSla(
      "2026-12-28T10:00:00.000Z",
      "2026-12-28T10:15:00.000Z",
      15,
    );
    expect(result.responseMinutes).toBe(15);
    expect(result.slaMet).toBe(true);
  });

  it("marks slaMet false when arrived after 15 minutes", () => {
    const result = computeResponseSla(
      "2026-12-28T10:00:00.000Z",
      "2026-12-28T10:19:00.000Z",
      15,
    );
    expect(result.responseMinutes).toBe(19);
    expect(result.slaMet).toBe(false);
    expect(
      formatSlaBadgeLabel({
        responseMinutes: result.responseMinutes,
        slaMet: result.slaMet,
        targetSlaMinutes: 15,
      }),
    ).toBe("SLA BREACH · 19m / 15m");
  });

  it("clamps sub-minute arrivals to at least 1 minute", () => {
    const result = computeResponseSla(
      "2026-12-28T10:00:00.000Z",
      "2026-12-28T10:00:10.000Z",
      15,
    );
    expect(result.responseMinutes).toBe(1);
    expect(result.slaMet).toBe(true);
  });
});

describe("V4.6.0 K9 deployment eligibility gate", () => {
  it("allows CLEARED dogs with future rabies expiry", () => {
    const res = checkK9DeploymentEligibility(
      {
        vetClearanceStatus: "CLEARED",
        rabiesExpiryDate: "2027-06-30",
        isActive: true,
      },
      "2026-12-28",
    );
    expect(res.eligible).toBe(true);
    expect(res.reason).toBeUndefined();
  });

  it("blocks dogs whose rabiesExpiryDate is in the past", () => {
    const res = checkK9DeploymentEligibility(
      {
        vetClearanceStatus: "CLEARED",
        rabiesExpiryDate: "2026-12-20",
        isActive: true,
      },
      "2026-12-28",
    );
    expect(res.eligible).toBe(false);
    expect(res.reason).toBe(K9_INELIGIBLE_BANNER);
  });

  it("blocks dogs on MEDICAL_HOLD even with future rabies expiry", () => {
    const res = checkK9DeploymentEligibility(
      {
        vetClearanceStatus: "MEDICAL_HOLD",
        rabiesExpiryDate: "2027-08-01",
        isActive: true,
      },
      "2026-12-28",
    );
    expect(res.eligible).toBe(false);
    expect(res.reason).toBe(K9_INELIGIBLE_BANNER);
  });

  it("blocks dogs with EXPIRED vet clearance status", () => {
    const res = checkK9DeploymentEligibility(
      {
        vetClearanceStatus: "EXPIRED",
        rabiesExpiryDate: "2027-08-01",
        isActive: true,
      },
      "2026-12-28",
    );
    expect(res.eligible).toBe(false);
    expect(res.reason).toBe(K9_INELIGIBLE_BANNER);
  });
});

describe("V4.6.0 Cloud mapping round-trip", () => {
  it("maps RapidResponseDispatch to/from exact Postgres snake_case columns", () => {
    const dispatch: RapidResponseDispatch = {
      id: "55555555-5555-5555-5555-555555555555",
      companyId: COMPANY_UUID,
      siteId: SITE_UUID,
      siteName: "Main Gate",
      clientId: CLIENT_UUID,
      triggerSource: "GUARD_SOS",
      vehicleCallsign: "UNIT-ALPHA",
      crewLeaderName: "Leader One",
      alarmReceivedUtc: "2026-12-28T10:00:00.000Z",
      dispatchedUtc: "2026-12-28T10:02:00.000Z",
      arrivedOnSceneUtc: "2026-12-28T10:11:00.000Z",
      resolvedUtc: "2026-12-28T10:25:00.000Z",
      targetSlaMinutes: 15,
      responseMinutes: 11,
      slaMet: true,
      status: "RESOLVED",
      sceneOutcome: "Perimeter secured.",
      publishedToClient: true,
      updatedAtUtc: "2026-12-28T10:25:00.000Z",
    };

    const row = toRemoteRapidResponse(dispatch, COMPANY_UUID);
    expect(row).toEqual({
      id: dispatch.id,
      company_id: COMPANY_UUID,
      region_id: null,
      zone_id: null,
      site_id: SITE_UUID,
      site_name: "Main Gate",
      client_id: CLIENT_UUID,
      trigger_source: "GUARD_SOS",
      vehicle_callsign: "UNIT-ALPHA",
      crew_leader_name: "Leader One",
      alarm_received_utc: "2026-12-28T10:00:00.000Z",
      dispatched_utc: "2026-12-28T10:02:00.000Z",
      arrived_on_scene_utc: "2026-12-28T10:11:00.000Z",
      resolved_utc: "2026-12-28T10:25:00.000Z",
      target_sla_minutes: 15,
      response_minutes: 11,
      sla_met: true,
      status: "RESOLVED",
      scene_outcome: "Perimeter secured.",
      published_to_client: true,
      updated_at_utc: "2026-12-28T10:25:00.000Z",
    });

    const roundTrip = fromRemoteRapidResponse(row, "2026-12-28T10:26:00.000Z");
    expect(roundTrip).toEqual({
      ...dispatch,
      syncedAtUtc: "2026-12-28T10:26:00.000Z",
    });
  });

  it("maps K9Unit to/from exact Postgres snake_case columns", () => {
    const k9: K9Unit = {
      id: "66666666-6666-6666-6666-666666666666",
      companyId: COMPANY_UUID,
      dogCode: "K9-07",
      dogName: "Rex",
      breed: "Belgian Malinois",
      assignedHandlerId: HANDLER_UUID,
      assignedSiteId: SITE_UUID,
      rabiesExpiryDate: "2027-05-15",
      vetClearanceStatus: "CLEARED",
      lastFedAtUtc: "2026-12-28T06:30:00.000Z",
      kennelNotes: "Healthy and alert.",
      isActive: true,
      updatedAtUtc: "2026-12-28T06:30:00.000Z",
    };

    const row = toRemoteK9Unit(k9, COMPANY_UUID);
    expect(row).toEqual({
      id: k9.id,
      company_id: COMPANY_UUID,
      region_id: null,
      zone_id: null,
      dog_code: "K9-07",
      dog_name: "Rex",
      breed: "Belgian Malinois",
      assigned_handler_id: HANDLER_UUID,
      assigned_site_id: SITE_UUID,
      rabies_expiry_date: "2027-05-15",
      vet_clearance_status: "CLEARED",
      last_fed_at_utc: "2026-12-28T06:30:00.000Z",
      kennel_notes: "Healthy and alert.",
      is_active: true,
      updated_at_utc: "2026-12-28T06:30:00.000Z",
    });

    const roundTrip = fromRemoteK9Unit(row, "2026-12-28T06:35:00.000Z");
    expect(roundTrip).toEqual({
      ...k9,
      syncedAtUtc: "2026-12-28T06:35:00.000Z",
    });
  });
});
