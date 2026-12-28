/**
 * Pure K9 Dog Registry & Vet Clearance Gate helpers (V4.6.0).
 */

import type { K9Unit, K9VetClearanceStatus } from "../types/domain";
import { formatKampalaDate } from "./time";

export const K9_INELIGIBLE_BANNER =
  "🚫 K9 Ineligible — Rabies/Vet Clearance Expired or Medical Hold";

export interface K9EligibilityResult {
  eligible: boolean;
  reason?: string;
}

export const K9_VET_STATUS_OPTIONS: Array<{
  value: K9VetClearanceStatus;
  label: string;
}> = [
  { value: "CLEARED", label: "Cleared" },
  { value: "DUE_SOON", label: "Due Soon" },
  { value: "EXPIRED", label: "Expired" },
  { value: "MEDICAL_HOLD", label: "Medical Hold" },
];

/**
 * Checks whether a K9 unit is eligible for active deployment on referenceDate (YYYY-MM-DD).
 * Blocks deployment if vetClearanceStatus is EXPIRED or MEDICAL_HOLD, or if rabiesExpiryDate < referenceDate.
 */
export function checkK9DeploymentEligibility(
  dog: Pick<K9Unit, "vetClearanceStatus" | "rabiesExpiryDate" | "isActive">,
  referenceDate: string = formatKampalaDate(),
): K9EligibilityResult {
  const refDay = referenceDate.slice(0, 10);
  const expiryDay = (dog.rabiesExpiryDate || "").slice(0, 10);

  if (
    dog.vetClearanceStatus === "EXPIRED" ||
    dog.vetClearanceStatus === "MEDICAL_HOLD" ||
    (expiryDay.length > 0 && expiryDay < refDay)
  ) {
    return {
      eligible: false,
      reason: K9_INELIGIBLE_BANNER,
    };
  }

  return { eligible: true };
}
