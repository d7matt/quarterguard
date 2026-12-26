/**
 * Instant WhatsApp Exception Escalation (Zamu / QuarterGuard).
 *
 * Stores the Control Room / Operations Manager WhatsApp number in localStorage
 * and builds a wa.me share link pre-filled with site, timestamp, GPS and
 * guard/weapon alert details so a supervisor can escalate a critical exception
 * with one tap.
 */

const PHONE_KEY = "zamu_ops_manager_phone";

const CRITICAL_EXCEPTION_KINDS = new Set([
  "GUARD_ABSENT",
  "GUARD_SLEEPING",
  "AMMO_DISCREPANCY",
  "WEAPON_SERIAL_MISMATCH",
  "EMPTY_AT_PARADE",
]);

/** Returns true when the exception category should trigger instant escalation. */
export function isCriticalException(category: string): boolean {
  return CRITICAL_EXCEPTION_KINDS.has(category);
}

/** Returns the stored Control Room WhatsApp number (with country code), or empty string. */
export function getOpsManagerPhone(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(PHONE_KEY) ?? "";
}

/** Saves the Control Room WhatsApp number to localStorage. Returns false if invalid. */
export function setOpsManagerPhone(phone: string): boolean {
  const cleaned = phone.trim().replace(/\s+/g, "");
  if (!/^\+?\d{8,}$/.test(cleaned)) return false;
  localStorage.setItem(PHONE_KEY, cleaned);
  return true;
}

/** Clears the stored Control Room WhatsApp number. */
export function clearOpsManagerPhone(): void {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(PHONE_KEY);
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
}

/** Builds the WhatsApp message body from the exception context. */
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

/**
 * Sends the alert via Capacitor Share when available, otherwise opens wa.me in
 * a new tab. Returns true when a send/share path was attempted.
 */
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
