/**
 * Instant WhatsApp Exception Escalation & Command Routing (Zamu / QuarterGuard).
 *
 * V4.6.1: Supports 3-Number Command Center (Primary #1 default, Backup #2, Backup #3)
 * and automatic CC routing to the site's District/Division Manager (Zone) and Regional Manager (Region).
 */

import type { Region, Site, Zone } from "../types/domain";

const PHONE_KEY = "zamu_ops_manager_phone";
const PHONE_KEY_2 = "zamu_command_center_phone_2";
const PHONE_KEY_3 = "zamu_command_center_phone_3";
const CLIENT_DESK_PHONE_KEY = "zamu_client_desk_phone";
export const QUARTERGUARD_SOFTWARE_SUPPORT_PHONE = "+256762900282";
export const QUARTERGUARD_SOFTWARE_SUPPORT_LABEL = "QuarterGuard Software Support";
export const EMERGENCY_FALLBACK_PHONE = "999";

// V5.4.0: WhatsApp module uses app version for diagnostic payloads
export const APP_VERSION = "5.4.0";

/**
 * Returns the company's configured Duty Officer / Control Room phone number,
 * or falls back to "999" emergency services if unconfigured. Never returns the
 * QuarterGuard vendor support number.
 */
export function getControlRoomDialNumber(): string {
  const dutyOfficer = normalizePhone(getOpsManagerPhone());
  return dutyOfficer || EMERGENCY_FALLBACK_PHONE;
}

/** Company client support desk phone number (pulled from companies.client_desk_phone). */
export function getClientDeskPhone(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(CLIENT_DESK_PHONE_KEY) ?? "";
}

export function setClientDeskPhone(phone: string): void {
  if (typeof localStorage === "undefined") return;
  const cleaned = normalizePhone(phone);
  if (cleaned) localStorage.setItem(CLIENT_DESK_PHONE_KEY, cleaned);
  else localStorage.removeItem(CLIENT_DESK_PHONE_KEY);
}

export interface CommandCenterContact {
  slot: 1 | 2 | 3;
  label: string;
  phone: string;
  isPrimary: boolean;
}

export interface EscalationCcRecipient {
  role: "DIVISION_MANAGER" | "REGIONAL_MANAGER";
  label: string;
  name: string;
  phone: string;
}

export interface EscalationRoutingPlan {
  primaryPhone: string;
  primaryLabel: string;
  backups: CommandCenterContact[];
  ccRecipients: EscalationCcRecipient[];
  ccLine: string;
}

const CRITICAL_EXCEPTION_KINDS = new Set([
  "GUARD_ABSENT",
  "GUARD_SLEEPING",
  "AMMO_DISCREPANCY",
  "WEAPON_SERIAL_MISMATCH",
  "EMPTY_AT_PARADE",
]);

function normalizePhone(phone: string): string {
  return phone.trim().replace(/\s+/g, "");
}

function isValidPhone(phone: string): boolean {
  return /^\+?\d{8,}$/.test(normalizePhone(phone));
}

export function isCriticalException(category: string): boolean {
  return CRITICAL_EXCEPTION_KINDS.has(category);
}

/** Command Center #1 (Primary Default) phone number. */
export function getOpsManagerPhone(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(PHONE_KEY) ?? "";
}

/** Command Center #2 (Backup) phone number. */
export function getCommandCenterPhone2(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(PHONE_KEY_2) ?? "";
}

/** Command Center #3 (Backup) phone number. */
export function getCommandCenterPhone3(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(PHONE_KEY_3) ?? "";
}

/** Returns all configured Command Center phone numbers (slot 1 is always Primary Default). */
export function getCommandCenterContacts(): CommandCenterContact[] {
  const entries: CommandCenterContact[] = [
    { slot: 1, label: "Command Center #1 (Primary)", phone: getOpsManagerPhone(), isPrimary: true },
    { slot: 2, label: "Command Center #2 (Backup)", phone: getCommandCenterPhone2(), isPrimary: false },
    { slot: 3, label: "Command Center #3 (Backup)", phone: getCommandCenterPhone3(), isPrimary: false },
  ];
  return entries.filter((c) => c.phone.trim().length > 0);
}

/** True when a real Command Center #1 / Duty Officer phone number has been configured. */
export function isOpsManagerPhoneConfigured(): boolean {
  const phone = getOpsManagerPhone();
  return Boolean(phone && phone.length > 0);
}

export function setOpsManagerPhone(phone: string): boolean {
  const cleaned = normalizePhone(phone);
  if (!isValidPhone(cleaned)) return false;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(PHONE_KEY, cleaned);
  }
  return true;
}

export function setCommandCenterPhone2(phone: string): boolean {
  const cleaned = normalizePhone(phone);
  if (!cleaned) {
    if (typeof localStorage !== "undefined") localStorage.removeItem(PHONE_KEY_2);
    return true;
  }
  if (!isValidPhone(cleaned)) return false;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(PHONE_KEY_2, cleaned);
  }
  return true;
}

export function setCommandCenterPhone3(phone: string): boolean {
  const cleaned = normalizePhone(phone);
  if (!cleaned) {
    if (typeof localStorage !== "undefined") localStorage.removeItem(PHONE_KEY_3);
    return true;
  }
  if (!isValidPhone(cleaned)) return false;
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(PHONE_KEY_3, cleaned);
  }
  return true;
}

export function setCommandCenterPhones(settings: {
  dutyOfficerPhone?: string;
  commandCenterPhone2?: string;
  commandCenterPhone3?: string;
}): boolean {
  let ok = true;
  if (settings.dutyOfficerPhone !== undefined) {
    if (settings.dutyOfficerPhone.trim()) {
      ok = setOpsManagerPhone(settings.dutyOfficerPhone) && ok;
    } else {
      clearOpsManagerPhone();
    }
  }
  if (settings.commandCenterPhone2 !== undefined) {
    ok = setCommandCenterPhone2(settings.commandCenterPhone2) && ok;
  }
  if (settings.commandCenterPhone3 !== undefined) {
    ok = setCommandCenterPhone3(settings.commandCenterPhone3) && ok;
  }
  return ok;
}

export function clearOpsManagerPhone(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(PHONE_KEY);
}

/**
 * Resolves the primary Command Center #1 target, backup Command Center #2/#3 numbers,
 * and automatic CC recipients (District/Division Manager on Zone + Regional Manager on Region).
 */
export function resolveEscalationRouting(params: {
  site?: Pick<Site, "zoneId" | "regionId"> | null;
  zones?: Zone[];
  regions?: Region[];
  fallbackPrimaryPhone?: string;
  commandCenter?: {
    dutyOfficerPhone?: string;
    commandCenterPhone2?: string;
    commandCenterPhone3?: string;
  };
}): EscalationRoutingPlan {
  const cc1 = normalizePhone(params.commandCenter?.dutyOfficerPhone ?? getOpsManagerPhone());
  const cc2 = normalizePhone(params.commandCenter?.commandCenterPhone2 ?? getCommandCenterPhone2());
  const cc3 = normalizePhone(params.commandCenter?.commandCenterPhone3 ?? getCommandCenterPhone3());
  const primaryPhone = cc1 || normalizePhone(params.fallbackPrimaryPhone ?? "");

  const backups: CommandCenterContact[] = [];
  if (cc2) backups.push({ slot: 2, label: "Command Center #2 (Backup)", phone: cc2, isPrimary: false });
  if (cc3) backups.push({ slot: 3, label: "Command Center #3 (Backup)", phone: cc3, isPrimary: false });

  const ccRecipients: EscalationCcRecipient[] = [];
  const site = params.site;
  if (site) {
    const zone = site.zoneId ? (params.zones ?? []).find((z) => z.id === site.zoneId) : undefined;
    const regionId = site.regionId ?? zone?.regionId;
    const region = regionId ? (params.regions ?? []).find((r) => r.id === regionId) : undefined;

    if (zone?.managerName || zone?.managerPhone) {
      ccRecipients.push({
        role: "DIVISION_MANAGER",
        label: "District/Division Manager",
        name: zone.managerName?.trim() || `${zone.name} Manager`,
        phone: normalizePhone(zone.managerPhone ?? ""),
      });
    }
    if (region?.regionalManagerName || region?.regionalManagerPhone) {
      ccRecipients.push({
        role: "REGIONAL_MANAGER",
        label: "Regional Manager",
        name: region.regionalManagerName?.trim() || `${region.name} Regional Manager`,
        phone: normalizePhone(region.regionalManagerPhone ?? ""),
      });
    }
  }

  const ccLine = ccRecipients.length
    ? `CC: ${ccRecipients.map((r) => (r.phone ? `${r.name} (${r.label}, ${r.phone})` : `${r.name} (${r.label})`)).join(" & ")}`
    : "";

  return {
    primaryPhone,
    primaryLabel: "Command Center #1 (Primary)",
    backups,
    ccRecipients,
    ccLine,
  };
}

/** Appends automatic CC routing line to any SOS or missed welfare alert body. */
export function appendCcLine(body: string, ccLine?: string): string {
  if (!ccLine) return body;
  return `${body}\n${ccLine}`;
}

/**
 * Returns true if the signed-in user role & scope should see a CC visibility badge
 * for alerts belonging to the given site/zone/region.
 */
export function isUserCcOnAlert(
  userRole: string | undefined,
  userZoneId: string | null | undefined,
  userRegionId: string | null | undefined,
  site?: Pick<Site, "zoneId" | "regionId"> | null,
): { isCc: boolean; badge: string } {
  if (!userRole || !site) return { isCc: false, badge: "" };
  if (userRole === "MANAGER" && userZoneId && site.zoneId === userZoneId) {
    return { isCc: true, badge: "CC: Division Manager" };
  }
  if (userRole === "REGIONAL_MANAGER" && userRegionId && site.regionId === userRegionId) {
    return { isCc: true, badge: "CC: Regional Manager" };
  }
  return { isCc: false, badge: "" };
}

/**
 * Routes Control Room / SOS WhatsApp number strictly to the company's
 * configured Command Center #1 (Duty Officer) phone. Never returns the
 * QuarterGuard vendor software support number.
 */
export function getWhatsAppNumberForRole(_role?: string): string {
  return getOpsManagerPhone();
}

interface WhatsAppAlertContext {
  brandName: string;
  siteName: string;
  siteId?: string;
  clientName?: string;
  areaZone?: string;
  category: string;
  occurredAtUtc: string;
  guardName?: string;
  guardBadge?: string;
  gps?: { lat: number; lng: number; accuracyMeters?: number };
  inspection?: {
    weaponSerial?: string;
    countedRounds?: number;
    guardStatus?: string;
    photoEvidenceDataUrl?: string;
  };
  summary?: string;
  ccLine?: string;
}

export function exceptionAlertText(ctx: WhatsAppAlertContext): string {
  const lines: string[] = [];
  lines.push(`🚨 *${ctx.brandName} — CRITICAL EXCEPTION ALERT*`);
  lines.push(`• *Site:* ${ctx.siteName}${ctx.clientName ? ` (${ctx.clientName})` : ""}`);
  lines.push(`• *Category:* ${ctx.category}`);
  lines.push(`• *Time:* ${formatLocalTime(ctx.occurredAtUtc)} (UTC)`);
  if (ctx.areaZone) lines.push(`• *Area:* ${ctx.areaZone}`);
  if (ctx.guardName || ctx.guardBadge) {
    lines.push(
      `• *Guard:* ${ctx.guardName ?? "Unknown"} ${
        ctx.guardBadge ? `(${ctx.guardBadge})` : ""
      }`,
    );
  }
  if (ctx.gps) {
    const acc = ctx.gps.accuracyMeters ? ` ±${ctx.gps.accuracyMeters}m` : "";
    lines.push(
      `• *GPS:* ${ctx.gps.lat.toFixed(6)}, ${ctx.gps.lng.toFixed(6)}${acc}`,
    );
  }
  if (ctx.inspection) {
    const parts: string[] = [];
    if (ctx.inspection.guardStatus) parts.push(`Status: ${ctx.inspection.guardStatus}`);
    if (ctx.inspection.weaponSerial) parts.push(`Weapon: ${ctx.inspection.weaponSerial}`);
    if (typeof ctx.inspection.countedRounds === "number")
      parts.push(`Ammo: ${ctx.inspection.countedRounds}`);
    if (ctx.inspection.photoEvidenceDataUrl) parts.push(`[Photo attached]`);
    if (parts.length > 0) lines.push(`• *Details:* ${parts.join(" | ")}`);
  }
  if (ctx.summary) lines.push(`• *Summary:* ${ctx.summary}`);
  if (ctx.ccLine) lines.push(`• *${ctx.ccLine}*`);
  lines.push(`_Sent instantly from ${ctx.brandName} (by QuarterGuard)._`);
  return lines.join("\n");
}

function formatLocalTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      timeZone: "Africa/Kampala",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export async function sendWhatsAppAlert(
  phone: string,
  text: string,
): Promise<boolean> {
  const cleaned = phone.replace(/\s+/g, "");
  const waNumber = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  const url = `https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`;

  try {
    const { Share } = await import("@capacitor/share");
    await Share.share({ title: "Zamu Critical Exception Alert", text, url });
    return true;
  } catch {
    // Capacitor Share not available or failed — fall back to wa.me link.
  }

  if (typeof window !== "undefined") {
    window.open(url, "_blank");
    return true;
  }
  return false;
}
