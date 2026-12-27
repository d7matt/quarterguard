import type { CompanySubscription } from "../types/domain";

export type SubscriptionState = 'ACTIVE' | 'GRACE_PERIOD' | 'RESTRICTED' | 'SUSPENDED';

export interface EvaluationResult {
  state: SubscriptionState;
  clockTamperDetected?: boolean;
}

export function evaluateSubscriptionState(
  sub: CompanySubscription,
  deviceNowUtc: string,
  lastVerifiedServerUtc: string | null
): EvaluationResult {
  // Clock-Drift Guard: If deviceNowUtc < lastVerifiedServerUtc
  if (lastVerifiedServerUtc && deviceNowUtc < lastVerifiedServerUtc) {
    return { state: 'RESTRICTED', clockTamperDetected: true };
  }

  // Date-Based Escalation
  const now = new Date(deviceNowUtc);
  const expiresAt = new Date(sub.expiryDate);

  if (sub.status === 'SUSPENDED') {
    return { state: 'SUSPENDED' };
  }

  if (now <= expiresAt) {
    return { state: 'ACTIVE' };
  }

  const daysOverdue = Math.floor((now.getTime() - expiresAt.getTime()) / (1000 * 60 * 60 * 24));

  if (daysOverdue >= 1 && daysOverdue <= 7) {
    return { state: 'GRACE_PERIOD' };
  } else if (daysOverdue >= 8 && daysOverdue <= 21) {
    return { state: 'RESTRICTED' };
  } else {
    // 22+ days overdue
    return { state: 'SUSPENDED' };
  }
}
