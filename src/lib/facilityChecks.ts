/**
 * Pure helpers for Securitas-style Facility Care Checklists (V4.4.0).
 */

import type { FacilityCheck } from "../types/domain";

export type FacilityCheckField =
  | "generatorFuelOk"
  | "perimeterLightsOk"
  | "fireExtinguisherOk"
  | "waterTankOk"
  | "gateLocksOk";

export const FACILITY_CHECK_ITEMS: ReadonlyArray<{ field: FacilityCheckField; label: string }> = [
  { field: "generatorFuelOk", label: "Generator / Fuel" },
  { field: "perimeterLightsOk", label: "Perimeter Lights" },
  { field: "fireExtinguisherOk", label: "Fire Extinguisher" },
  { field: "waterTankOk", label: "Water Tank" },
  { field: "gateLocksOk", label: "Gate Locks" },
];

export type FacilityCheckFlags = Pick<FacilityCheck, FacilityCheckField>;

/** Returns human-readable labels for every unchecked (false) facility item. */
export function getFacilityCheckIssues(check: FacilityCheckFlags): string[] {
  return FACILITY_CHECK_ITEMS.filter((item) => !check[item.field]).map((item) => item.label);
}

/** True when any facility care item is unchecked and needs maintenance attention. */
export function hasMaintenanceAlert(check: FacilityCheckFlags): boolean {
  return getFacilityCheckIssues(check).length > 0;
}

/** Builds a short Maintenance Alert message for UI banners and client summaries. */
export function formatMaintenanceAlert(check: FacilityCheckFlags): string {
  const issues = getFacilityCheckIssues(check);
  if (issues.length === 0) return "All facility checks OK";
  return `Maintenance Alert: ${issues.join(", ")}`;
}
