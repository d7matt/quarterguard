/**
 * Pure Rapid Response & Alarm Dispatch SLA helpers (V4.6.0).
 */

import type { RapidResponseDispatch, RapidResponseTriggerSource } from "../types/domain";

export interface ResponseSlaResult {
  responseMinutes: number;
  slaMet: boolean;
}

export const DEFAULT_TARGET_SLA_MINUTES = 15;

export const TRIGGER_SOURCE_OPTIONS: Array<{
  value: RapidResponseTriggerSource;
  label: string;
}> = [
  { value: "ALARM_SIGNAL", label: "Alarm Signal" },
  { value: "GUARD_SOS", label: "Guard SOS" },
  { value: "CLIENT_CALL", label: "Client Call" },
  { value: "SUPERVISOR_ESCALATION", label: "Supervisor Escalation" },
];

export function formatTriggerSource(source: RapidResponseTriggerSource): string {
  switch (source) {
    case "ALARM_SIGNAL":
      return "Alarm Signal";
    case "GUARD_SOS":
      return "Guard SOS";
    case "SOS_PANIC":
      return "SOS Panic";
    case "CLIENT_CALL":
      return "Client Call";
    case "SUPERVISOR_ESCALATION":
      return "Supervisor Escalation";
  }
}

/**
 * Computes elapsed response minutes from alarm receipt to arrival on scene
 * and whether the dispatch met its target SLA.
 */
export function computeResponseSla(
  alarmReceivedUtc: string,
  arrivedOnSceneUtc: string,
  targetSlaMinutes: number = DEFAULT_TARGET_SLA_MINUTES,
): ResponseSlaResult {
  const receivedMs = new Date(alarmReceivedUtc).getTime();
  const arrivedMs = new Date(arrivedOnSceneUtc).getTime();

  if (Number.isNaN(receivedMs) || Number.isNaN(arrivedMs)) {
    throw new Error("Invalid timestamp passed to computeResponseSla.");
  }

  const responseMinutes = Math.max(1, Math.round((arrivedMs - receivedMs) / 60000));
  return {
    responseMinutes,
    slaMet: responseMinutes <= targetSlaMinutes,
  };
}

/** Formats the SLA badge label for display on dispatch cards and client portal. */
export function formatSlaBadgeLabel(
  dispatch: Pick<RapidResponseDispatch, "responseMinutes" | "slaMet" | "targetSlaMinutes">,
): string | null {
  if (dispatch.responseMinutes == null || dispatch.slaMet == null) return null;
  const status = dispatch.slaMet ? "SLA MET" : "SLA BREACH";
  return `${status} · ${dispatch.responseMinutes}m / ${dispatch.targetSlaMinutes}m`;
}
