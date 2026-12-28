import type { CompanySubscription } from "../types/domain";

export type SubscriptionState = 'ACTIVE' | 'GRACE_PERIOD' | 'RESTRICTED' | 'SUSPENDED';

export interface EvaluationResult {
  state: SubscriptionState;
  clockTamperDetected?: boolean;
}

const CLOCK_SKEW_TOLERANCE_MS = 60_000;

export function evaluateSubscriptionState(
  sub: CompanySubscription,
  deviceNowUtc: string,
  lastVerifiedServerUtc: string | null
): EvaluationResult {
  // Explicit server SUSPENDED always wins, even if the device clock is rolled back.
  if (sub.status === 'SUSPENDED') {
    return { state: 'SUSPENDED' };
  }

  const nowMs = new Date(deviceNowUtc).getTime();

  // Clock-Drift Guard with 60-second tolerance for normal clock skew.
  if (lastVerifiedServerUtc) {
    const lastServerMs = new Date(lastVerifiedServerUtc).getTime();
    if (!Number.isNaN(lastServerMs) && nowMs + CLOCK_SKEW_TOLERANCE_MS < lastServerMs) {
      return { state: 'RESTRICTED', clockTamperDetected: true };
    }
  }

  // Explicit HQ status overrides an unexpired date.
  if (sub.status === 'RESTRICTED') {
    return { state: 'RESTRICTED' };
  }
  if (sub.status === 'GRACE_PERIOD') {
    return { state: 'GRACE_PERIOD' };
  }

  // Date-Based Escalation
  const expiresAtMs = new Date(sub.expiryDate).getTime();
  if (nowMs <= expiresAtMs) {
    return { state: 'ACTIVE' };
  }

  const daysOverdue = Math.floor((nowMs - expiresAtMs) / (1000 * 60 * 60 * 24));

  if (daysOverdue <= 7) {
    return { state: 'GRACE_PERIOD' };
  } else if (daysOverdue <= 21) {
    return { state: 'RESTRICTED' };
  } else {
    // 22+ days overdue
    return { state: 'SUSPENDED' };
  }
}
