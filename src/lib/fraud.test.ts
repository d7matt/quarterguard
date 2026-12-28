import { describe, it, expect } from "vitest";
import { evaluateFraud, evaluateStrictVerified, haversineMeters } from "./fraud";
import type { PatrolEvent, Site, FraudFlag } from "../types/domain";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const now = () => new Date("2026-12-25T22:00:00.000Z").toISOString();

function site(overrides: Partial<Site> = {}): Site {
  return {
    id: "s1",
    name: "Ntinda",
    clientName: "Acme Ltd",
    clientId: "c1",
    areaZone: "Kampala",
    checkInIntervalMinutes: 60,
    gateCode: "AAAAAAAAAAAA",
    gateQrPayload: "AP1|AAAAAAAAAAAA",
    active: true,
    createdAt: now(),
    updatedAt: now(),
    schemaVersion: 1,
    revision: 1,
    lat: 0.3476,
    lng: 32.5825,
    geofenceRadiusMeters: 100,
    shiftStart: "20:00",
    shiftEnd: "06:00",
    expectedIntervalMinutes: 60,
    ...overrides,
  };
}

function event(overrides: Partial<PatrolEvent> = {}): PatrolEvent {
  return {
    schemaVersion: 1,
    eventId: "e1",
    kind: "SCAN",
    voidsEventId: null,
    companyId: "c1",
    deviceId: "d1",
    sequenceNumber: 1,
    prevEventHash: "",
    eventHash: "hash1",
    siteId: "s1",
    siteRevision: 1,
    scannedById: "g1",
    guardOnPostId: "g1",
    deviceTimestampUtc: now(),
    gpsTimestampUtc: now(),
    monotonicBootMs: 1000,
    bootCount: 1,
    lat: 0.3476,
    lng: 32.5825,
    accuracyMeters: 10,
    distanceFromSiteMeters: 5,
    verificationStatus: "VERIFIED",
    fraudFlags: [],
    status: "ALL_CLEAR",
    notes: "",
    ...overrides,
  };
}

const baseInputs = (overrides: Partial<Parameters<typeof evaluateFraud>[0]> = {}) => ({
  event: event(),
  site: site(),
  previousEvent: null,
  previousEvents: [],
  guardConfirmed: true,
  clockChecked: true,
  referenceTimeMs: new Date("2026-12-25T22:00:00.000Z").getTime(),
  captureStartedAtMs: new Date("2026-12-25T21:58:30.000Z").getTime(),
  gpsFixReceivedAtMs: new Date("2026-12-25T21:58:45.000Z").getTime(),
  isManualLocation: false,
  isMockLocation: false,
  ...overrides,
});

function flagsOf(inputs: Partial<Parameters<typeof evaluateFraud>[0]> = {}): FraudFlag[] {
  return evaluateFraud(baseInputs(inputs)).flags;
}

// ---------------------------------------------------------------------------
// haversine sanity
// ---------------------------------------------------------------------------

describe("haversineMeters", () => {
  it("returns 0 for identical points", () => {
    expect(haversineMeters(0.3476, 32.5825, 0.3476, 32.5825)).toBe(0);
  });
  it("returns a positive distance for distinct points", () => {
    const d = haversineMeters(0.3476, 32.5825, 0.35, 32.6);
    expect(d).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Blocking rules
// ---------------------------------------------------------------------------

describe("GPS_MISSING (blocking)", () => {
  it("flags when no GPS fix captured", () => {
    const flags = flagsOf({
      event: event({ lat: null, lng: null, gpsTimestampUtc: null }),
    });
    expect(flags).toContain("GPS_MISSING");
    expect(evaluateFraud(baseInputs({ event: event({ lat: null, lng: null, gpsTimestampUtc: null }) })).blocking).toBe(true);
  });

  it("flags when capture sequence takes longer than 90s", () => {
    const started = new Date("2026-12-25T21:57:00.000Z").getTime();
    const received = new Date("2026-12-25T21:58:40.000Z").getTime(); // 100s later
    const flags = flagsOf({
      captureStartedAtMs: started,
      gpsFixReceivedAtMs: received,
    });
    expect(flags).toContain("GPS_MISSING");
  });

  it("does not flag GPS_MISSING when fix arrives within 90s", () => {
    const started = new Date("2026-12-25T21:58:30.000Z").getTime();
    const received = new Date("2026-12-25T21:58:45.000Z").getTime(); // 15s
    const flags = flagsOf({ captureStartedAtMs: started, gpsFixReceivedAtMs: received });
    expect(flags).not.toContain("GPS_MISSING");
  });
});

describe("MANUAL_LOCATION (blocking)", () => {
  it("flags manual location", () => {
    expect(flagsOf({ isManualLocation: true })).toContain("MANUAL_LOCATION");
    expect(evaluateFraud(baseInputs({ isManualLocation: true })).blocking).toBe(true);
  });
  it("does not flag when GPS used", () => {
    expect(flagsOf({ isManualLocation: false })).not.toContain("MANUAL_LOCATION");
  });
});

describe("MOCK_LOCATION (blocking)", () => {
  it("flags mock location", () => {
    expect(flagsOf({ isMockLocation: true })).toContain("MOCK_LOCATION");
    expect(evaluateFraud(baseInputs({ isMockLocation: true })).blocking).toBe(true);
  });
});

describe("POOR_GPS_ACCURACY (blocking)", () => {
  it("flags accuracy worse than 50 m", () => {
    expect(flagsOf({ event: event({ accuracyMeters: 60 }) })).toContain("POOR_GPS_ACCURACY");
  });
  it("flags exactly 50 m? no - threshold is > 50, so 50 is fine", () => {
    expect(flagsOf({ event: event({ accuracyMeters: 50 }) })).not.toContain("POOR_GPS_ACCURACY");
  });
  it("flags 50.1 m", () => {
    expect(flagsOf({ event: event({ accuracyMeters: 50.1 }) })).toContain("POOR_GPS_ACCURACY");
  });
  it("does not flag when no GPS fix (accuracy null)", () => {
    expect(flagsOf({ event: event({ lat: null, lng: null, gpsTimestampUtc: null, accuracyMeters: null }) }))
      .not.toContain("POOR_GPS_ACCURACY");
  });
});

describe("Geofence rules (blocking)", () => {

  it("OUTSIDE_GEOFENCE when d - a > r", () => {
    // d = 200, a = 10, r = 100 => margin 190 > 100
    const flags = flagsOf({
      site: site({ geofenceRadiusMeters: 100 }),
      event: event({ distanceFromSiteMeters: 200, accuracyMeters: 10 }),
    });
    expect(flags).toContain("OUTSIDE_GEOFENCE");
    expect(flags).not.toContain("GEOFENCE_AMBIGUOUS");
  });

  it("GEOFENCE_AMBIGUOUS when d > r && d - a <= r", () => {
    // d = 150, a = 60, r = 100 => d > 100, margin 90 <= 100
    const flags = flagsOf({
      site: site({ geofenceRadiusMeters: 100 }),
      event: event({ distanceFromSiteMeters: 150, accuracyMeters: 60 }),
    });
    expect(flags).toContain("GEOFENCE_AMBIGUOUS");
    expect(flags).not.toContain("OUTSIDE_GEOFENCE");
  });

  it("no geofence flag when inside radius (d <= r)", () => {
    const flags = flagsOf({
      site: site({ geofenceRadiusMeters: 100 }),
      event: event({ distanceFromSiteMeters: 50, accuracyMeters: 10 }),
    });
    expect(flags).not.toContain("OUTSIDE_GEOFENCE");
    expect(flags).not.toContain("GEOFENCE_AMBIGUOUS");
  });

  it("no geofence flag when no site", () => {
    expect(flagsOf({ site: null })).not.toContain("OUTSIDE_GEOFENCE");
    expect(flagsOf({ site: null })).not.toContain("GEOFENCE_AMBIGUOUS");
  });

  it("does not trigger OUTSIDE_GEOFENCE when site lat or lng is null", () => {
    const missingLat = site({ lat: null as unknown as number, lng: 32.5825, geofenceRadiusMeters: 50 });
    const missingLng = site({ lat: 0.3476, lng: null as unknown as number, geofenceRadiusMeters: 50 });

    expect(flagsOf({ site: missingLat, event: event({ distanceFromSiteMeters: 500, accuracyMeters: 5 }) }))
      .not.toContain("OUTSIDE_GEOFENCE");
    expect(flagsOf({ site: missingLng, event: event({ distanceFromSiteMeters: 500, accuracyMeters: 5 }) }))
      .not.toContain("OUTSIDE_GEOFENCE");
  });
});

describe("CLOCK_SKEW_DETECTED (blocking)", () => {
  const ref = new Date("2026-12-25T22:00:00.000Z").getTime();

  it("flags skew > 120s", () => {
    // device 150s ahead of reference
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date(ref + 150_000).toISOString() }),
      referenceTimeMs: ref,
    });
    expect(flags).toContain("CLOCK_SKEW_DETECTED");
  });

  it("flags skew > 120s behind", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date(ref - 150_000).toISOString() }),
      referenceTimeMs: ref,
    });
    expect(flags).toContain("CLOCK_SKEW_DETECTED");
  });

  it("does not flag when within 120s", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date(ref + 60_000).toISOString() }),
      referenceTimeMs: ref,
    });
    expect(flags).not.toContain("CLOCK_SKEW_DETECTED");
  });

  it("does not flag when no reference time", () => {
    expect(flagsOf({ referenceTimeMs: null })).not.toContain("CLOCK_SKEW_DETECTED");
  });
});

describe("OUT_OF_SEQUENCE_TIME (blocking)", () => {
  const prev = event({ deviceTimestampUtc: new Date("2026-12-25T22:00:10.000Z").toISOString() });

  it("flags when current is more than 5s before previous", () => {
    // current 22:00:00, prev 22:00:10 => 10s before prev
    const flags = flagsOf({
      previousEvent: prev,
      event: event({ deviceTimestampUtc: new Date("2026-12-25T22:00:00.000Z").toISOString() }),
    });
    expect(flags).toContain("OUT_OF_SEQUENCE_TIME");
  });

  it("does not flag when current is within 5s before previous", () => {
    const flags = flagsOf({
      previousEvent: prev,
      event: event({ deviceTimestampUtc: new Date("2026-12-25T22:00:07.000Z").toISOString() }), // 3s before
    });
    expect(flags).not.toContain("OUT_OF_SEQUENCE_TIME");
  });

  it("does not flag when current is after previous", () => {
    const flags = flagsOf({
      previousEvent: prev,
      event: event({ deviceTimestampUtc: new Date("2026-12-25T22:00:20.000Z").toISOString() }),
    });
    expect(flags).not.toContain("OUT_OF_SEQUENCE_TIME");
  });
});

describe("IMPOSSIBLE_TRAVEL (blocking)", () => {
  const prev = event({
    deviceTimestampUtc: new Date("2026-12-25T22:00:00.000Z").toISOString(),
    lat: 0.3476,
    lng: 32.5825,
  });

  it("flags > 500 m and > 100 km/h", () => {
    // ~1 km away, 10 seconds later => 360 km/h
    const flags = flagsOf({
      previousEvent: prev,
      event: event({
        deviceTimestampUtc: new Date("2026-12-25T22:00:10.000Z").toISOString(),
        lat: 0.3566, // roughly 1 km north
        lng: 32.5825,
      }),
    });
    expect(flags).toContain("IMPOSSIBLE_TRAVEL");
  });

  it("does not flag when too close (< 500 m)", () => {
    const flags = flagsOf({
      previousEvent: prev,
      event: event({
        deviceTimestampUtc: new Date("2026-12-25T22:00:01.000Z").toISOString(),
        lat: 0.3481, // ~50 m away
        lng: 32.5825,
      }),
    });
    expect(flags).not.toContain("IMPOSSIBLE_TRAVEL");
  });

  it("does not flag when slow (< 100 km/h)", () => {
    // 1 km away over 1 hour => ~3.6 km/h
    const flags = flagsOf({
      previousEvent: prev,
      event: event({
        deviceTimestampUtc: new Date("2026-12-25T23:00:00.000Z").toISOString(),
        lat: 0.3566,
        lng: 32.5825,
      }),
    });
    expect(flags).not.toContain("IMPOSSIBLE_TRAVEL");
  });

  it("does not flag when previous has no location", () => {
    const flags = flagsOf({
      previousEvent: event({ lat: null, lng: null, deviceTimestampUtc: now() }),
    });
    expect(flags).not.toContain("IMPOSSIBLE_TRAVEL");
  });
});

// ---------------------------------------------------------------------------
// Non-blocking rules
// ---------------------------------------------------------------------------

describe("DUPLICATE_SCAN (non-blocking)", () => {
  it("flags same site/device within 10 minutes", () => {
    const prev = event({
      deviceTimestampUtc: new Date("2026-12-25T21:55:00.000Z").toISOString(), // 5 min before
    });
    const flags = flagsOf({
      previousEvents: [prev],
      event: event({ deviceTimestampUtc: new Date("2026-12-25T22:00:00.000Z").toISOString() }),
    });
    expect(flags).toContain("DUPLICATE_SCAN");
    expect(evaluateFraud(baseInputs({ previousEvents: [prev] })).blocking).toBe(false);
  });

  it("does not flag different site", () => {
    const flags = flagsOf({
      previousEvents: [event({ siteId: "s2" })],
    });
    expect(flags).not.toContain("DUPLICATE_SCAN");
  });

  it("does not flag different device", () => {
    const flags = flagsOf({
      previousEvents: [event({ deviceId: "d2" })],
    });
    expect(flags).not.toContain("DUPLICATE_SCAN");
  });

  it("does not flag older than 10 minutes", () => {
    const prev = event({
      deviceTimestampUtc: new Date("2026-12-25T21:49:00.000Z").toISOString(), // 11 min before
    });
    const flags = flagsOf({ previousEvents: [prev] });
    expect(flags).not.toContain("DUPLICATE_SCAN");
  });
});

describe("CLOCK_UNCHECKED (non-blocking)", () => {
  it("flags when clock not checked", () => {
    expect(flagsOf({ clockChecked: false })).toContain("CLOCK_UNCHECKED");
    expect(evaluateFraud(baseInputs({ clockChecked: false })).blocking).toBe(false);
  });
});

describe("DEVICE_REBOOTED (non-blocking)", () => {
  it("flags when boot count changed since previous", () => {
    const flags = flagsOf({
      previousEvent: event({ bootCount: 1 }),
      event: event({ bootCount: 2 }),
    });
    expect(flags).toContain("DEVICE_REBOOTED");
  });
  it("does not flag when boot count unchanged", () => {
    expect(flagsOf({ previousEvent: event({ bootCount: 1 }), event: event({ bootCount: 1 }) }))
      .not.toContain("DEVICE_REBOOTED");
  });
});

describe("OUTSIDE_SHIFT (non-blocking, Africa/Kampala UTC+3)", () => {
  it("flags when check-in outside shift (10:00 UTC = 13:00 EAT, shift 20:00-06:00)", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date("2026-12-25T10:00:00.000Z").toISOString() }),
      site: site({ shiftStart: "20:00", shiftEnd: "06:00" }),
    });
    expect(flags).toContain("OUTSIDE_SHIFT");
  });

  it("does not flag when within shift (17:30 UTC = 20:30 EAT, overnight shift 20:00-06:00)", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date("2026-12-25T17:30:00.000Z").toISOString() }),
      site: site({ shiftStart: "20:00", shiftEnd: "06:00" }),
    });
    expect(flags).not.toContain("OUTSIDE_SHIFT");
  });

  it("flags when past shift end in EAT (03:30 UTC = 06:30 EAT, overnight shift 20:00-06:00)", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date("2026-12-26T03:30:00.000Z").toISOString() }),
      site: site({ shiftStart: "20:00", shiftEnd: "06:00" }),
    });
    expect(flags).toContain("OUTSIDE_SHIFT");
  });

  it("does not flag when within shift (02:00 UTC = 05:00 EAT, overnight shift 20:00-06:00)", () => {
    const flags = flagsOf({
      event: event({ deviceTimestampUtc: new Date("2026-12-26T02:00:00.000Z").toISOString() }),
      site: site({ shiftStart: "20:00", shiftEnd: "06:00" }),
    });
    expect(flags).not.toContain("OUTSIDE_SHIFT");
  });

  it("does not flag when no shift times", () => {
    const flags = flagsOf({ site: site({ shiftStart: "", shiftEnd: "" }) });
    expect(flags).not.toContain("OUTSIDE_SHIFT");
  });
});

describe("GUARD_NOT_CONFIRMED (non-blocking)", () => {
  it("flags when guard not confirmed", () => {
    expect(flagsOf({ guardConfirmed: false })).toContain("GUARD_NOT_CONFIRMED");
    expect(evaluateFraud(baseInputs({ guardConfirmed: false })).blocking).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Blocking vs non-blocking overall
// ---------------------------------------------------------------------------

describe("blocking classification", () => {
  it("blocks when any blocking flag present", () => {
    const r = evaluateFraud(baseInputs({ isManualLocation: true }));
    expect(r.blocking).toBe(true);
    expect(r.flags).toContain("MANUAL_LOCATION");
  });

  it("does not block when only non-blocking flags present", () => {
    const r = evaluateFraud(baseInputs({ clockChecked: false, guardConfirmed: false }));
    expect(r.blocking).toBe(false);
    expect(r.flags).toContain("CLOCK_UNCHECKED");
    expect(r.flags).toContain("GUARD_NOT_CONFIRMED");
  });

  it("returns no flags and not blocking for a clean event", () => {
    const r = evaluateFraud(baseInputs());
    expect(r.flags).toEqual([]);
    expect(r.blocking).toBe(false);
    expect(r.reasons).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Wave A strict VERIFIED gate (evaluateStrictVerified)
// ---------------------------------------------------------------------------

function strictInputs(overrides: Partial<Parameters<typeof evaluateStrictVerified>[0]> = {}) {
  return {
    source: "QR",
    lat: 0.3476,
    lng: 32.5825,
    gpsTimestampUtc: now(),
    distanceFromSiteMeters: 5,
    site: site(),
    isMockLocation: false,
    pinOk: true,
    ...overrides,
  } as Parameters<typeof evaluateStrictVerified>[0];
}

describe("evaluateStrictVerified (Wave A gate)", () => {
  it("VERIFIED when QR + live GPS inside geofence + valid PIN", () => {
    const r = evaluateStrictVerified(strictInputs());
    expect(r.verificationStatus).toBe("VERIFIED");
    expect(r.disqualifyingFlags).toEqual([]);
    expect(r.requiresApproval).toBe(false);
  });

  it("UNVERIFIED + MANUAL_LOCATION when site is manually picked (source MANUAL_SITE)", () => {
    const r = evaluateStrictVerified(strictInputs({ source: "MANUAL_SITE", pinOk: true }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("MANUAL_LOCATION");
    expect(r.requiresApproval).toBe(true);
  });

  it("UNVERIFIED + MANUAL_LOCATION when source is MANUAL_CODE", () => {
    const r = evaluateStrictVerified(strictInputs({ source: "MANUAL_CODE", pinOk: true }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("MANUAL_LOCATION");
  });

  it("UNVERIFIED + GPS_MISSING when no GPS fix", () => {
    const r = evaluateStrictVerified(strictInputs({ lat: null, lng: null, gpsTimestampUtc: null }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("GPS_MISSING");
  });

  it("UNVERIFIED + MOCK_GPS when isMockLocation is true", () => {
    const r = evaluateStrictVerified(strictInputs({ isMockLocation: true }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("MOCK_LOCATION");
  });

  it("UNVERIFIED + OUTSIDE_GEOFENCE when GPS fix outside site radius", () => {
    const r = evaluateStrictVerified(strictInputs({ distanceFromSiteMeters: 500, site: site({ geofenceRadiusMeters: 75 }) }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("OUTSIDE_GEOFENCE");
  });

  it("UNVERIFIED + INVALID_PIN when PIN missing or wrong", () => {
    const r = evaluateStrictVerified(strictInputs({ pinOk: false }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("INVALID_PIN");
  });

  it("accumulates all disqualifying flags when multiple rules fail", () => {
    const r = evaluateStrictVerified(
      strictInputs({ source: "MANUAL_SITE", lat: null, lng: null, gpsTimestampUtc: null, pinOk: false }),
    );
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("MANUAL_LOCATION");
    expect(r.disqualifyingFlags).toContain("GPS_MISSING");
    expect(r.disqualifyingFlags).toContain("INVALID_PIN");
    expect(r.requiresApproval).toBe(true);
  });

  it("no site => geofence cannot be verified; missing GPS still disqualifies", () => {
    const r = evaluateStrictVerified(strictInputs({ site: null, pinOk: true, lat: null, lng: null, gpsTimestampUtc: null }));
    expect(r.verificationStatus).toBe("UNVERIFIED");
    expect(r.disqualifyingFlags).toContain("GPS_MISSING");
    expect(r.requiresApproval).toBe(true);
  });

  it("does not add OUTSIDE_GEOFENCE when site coordinates are missing", () => {
    const siteNoCoords = site({ lat: null as unknown as number, lng: null as unknown as number, geofenceRadiusMeters: 50 });
    const r = evaluateStrictVerified(strictInputs({ site: siteNoCoords, distanceFromSiteMeters: 999 }));
    expect(r.disqualifyingFlags).not.toContain("OUTSIDE_GEOFENCE");
    expect(r.verificationStatus).toBe("VERIFIED");
  });
});

