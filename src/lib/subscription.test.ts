import { describe, test, expect } from "vitest";
import { evaluateSubscriptionState } from "./subscription";
import type { CompanySubscription } from "../types/domain";

describe("evaluateSubscriptionState", () => {
  const baseSub: CompanySubscription = {
    id: "sub-1",
    companyId: "comp-1",
    planName: "Standard",
    status: "ACTIVE",
    expiryDate: "2027-12-31",
    featuresEnabled: ["CHECK_IN", "INCIDENTS", "SOS", "SYNC"],
  };

  test("ACTIVE: subscription not yet expired", () => {
    const result = evaluateSubscriptionState(baseSub, "2026-12-20T10:00:00Z", null);
    expect(result.state).toBe("ACTIVE");
    expect(result.clockTamperDetected).toBeUndefined();
  });

  test("GRACE_PERIOD: 3 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2026-12-25T10:00:00Z",
      null
    );
    expect(result.state).toBe("GRACE_PERIOD");
  });

  test("RESTRICTED: 10 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2026-12-31T10:00:00Z",
      null
    );
    expect(result.state).toBe("RESTRICTED");
  });

  test("SUSPENDED: 25 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2027-01-16T10:00:00Z",
      null
    );
    expect(result.state).toBe("SUSPENDED");
  });

  test("SUSPENDED: sub.status === 'SUSPENDED' overrides date logic", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, status: "SUSPENDED", expiryDate: "2027-12-31T10:00:00Z" },
      "2027-01-16T10:00:00Z",
      null
    );
    expect(result.state).toBe("SUSPENDED");
  });

  test("clockTamperDetected: deviceNowUtc < lastVerifiedServerUtc", () => {
    const result = evaluateSubscriptionState(
      baseSub,
      "2026-12-10T10:00:00Z", // device time is earlier
      "2026-12-20T10:00:00Z"  // last verified server time is later
    );
    expect(result.state).toBe("RESTRICTED");
    expect(result.clockTamperDetected).toBe(true);
  });

  test("ACTIVE: deviceNowUtc === lastVerifiedServerUtc is NOT clock tampering", () => {
    const result = evaluateSubscriptionState(
      baseSub,
      "2026-12-20T10:00:00Z",
      "2026-12-20T10:00:00Z"
    );
    expect(result.state).toBe("ACTIVE");
    expect(result.clockTamperDetected).toBeUndefined();
  });

  test("ACTIVE: now before expiry date", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2027-06-30T10:00:00Z" },
      "2026-12-20T10:00:00Z",
      null
    );
    expect(result.state).toBe("ACTIVE");
  });

  test("GRACE_PERIOD: exactly 7 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2026-12-29T10:00:00Z",
      null
    );
    // 7 days overdue (inclusive day 1-7) -> GRACE_PERIOD
    expect(result.state).toBe("GRACE_PERIOD");
  });

  test("RESTRICTED: exactly 8 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2026-12-30T10:00:00Z",
      null
    );
    // 8 days overdue -> RESTRICTED
    expect(result.state).toBe("RESTRICTED");
  });

  test("SUSPENDED: exactly 22 days overdue", () => {
    const result = evaluateSubscriptionState(
      { ...baseSub, expiryDate: "2026-12-22T10:00:00Z" },
      "2027-01-13T10:00:00Z",
      null
    );
    // 22 days overdue -> SUSPENDED
    expect(result.state).toBe("SUSPENDED");
  });
});
