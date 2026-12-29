/**
 * Pure helpers for the Public Anti-Impostor Guard-Verification QR Badge (V4.4.0).
 *
 * Security rule: public payloads use an explicit allowlist and must NEVER include
 * NIN, NSSF number, phone number, PIN hash/salt, or any pay/deduction fields.
 */

import { brand } from "../brand";
import type { Guard } from "../types/domain";

export const DEFAULT_PUBLIC_VERIFY_BASE_URL = "https://quarterguard.vercel.app";
export const DEFAULT_VERIFY_BASE_URL = DEFAULT_PUBLIC_VERIFY_BASE_URL;

export interface GuardBadgePublicPayload {
  guardId: string;
  verified: boolean;
  active: boolean;
  name: string;
  forceNumber: string;
  specialization: string;
  careerRank: string;
  vettingStatus: "VERIFIED" | "PENDING" | "EXPIRED";
  companyName: string;
}

const ROLE_RANK_LABELS: Record<string, string> = {
  DIRECTOR: "Director",
  REGIONAL_MANAGER: "Regional Manager",
  OPS_MANAGER: "Operations Manager",
  MANAGER: "Manager",
  SUPERVISOR: "Supervisor",
  DUTY_OFFICER: "Duty Officer",
  ARMOURY: "Armoury Officer",
  GUARD: "Security Guard",
  CLIENT: "Client",
};

export function formatCareerRank(role?: string | null): string {
  if (!role) return "Security Guard";
  const key = role.trim().toUpperCase();
  return ROLE_RANK_LABELS[key] ?? role.replace(/_/g, " ");
}

export function formatSpecialization(spec?: string | null): string {
  if (!spec) return "UNARMED";
  return spec.trim().toUpperCase();
}

/**
 * Returns the public origin for QR badge URLs. Uses the live HTTPS origin on
 * web deployments, and falls back to https://quarterguard.vercel.app on localhost,
 * native Capacitor builds, non-HTTPS origins, or the bare https://vercel.app root.
 */
export function getGuardBadgeBaseUrl(): string {
  if (typeof window !== "undefined" && window.location) {
    const { protocol, hostname, origin } = window.location;
    const isLocalOrNative =
      !origin ||
      protocol !== "https:" ||
      origin.startsWith("http://") ||
      origin.startsWith("capacitor://") ||
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname.endsWith(".local");
    const isBareVercelRoot =
      origin === "https://vercel.app" ||
      hostname === "vercel.app" ||
      hostname === "www.vercel.app";
    if (!isLocalOrNative && !isBareVercelRoot) return origin;
  }
  return DEFAULT_PUBLIC_VERIFY_BASE_URL;
}

/** Builds the scannable public verification URL for a guard badge. */
export function buildGuardVerificationUrl(
  guardId: string,
  baseUrl: string = DEFAULT_PUBLIC_VERIFY_BASE_URL,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/?verifyGuard=${encodeURIComponent(guardId.trim())}`;
}

/** Reads `?verifyGuard=<guardId>` from a query string (defaults to window.location.search). */
export function readVerifyGuardIdFromSearch(search?: string): string | null {
  const raw = search ?? (typeof window !== "undefined" ? window.location.search : "");
  if (!raw) return null;
  const params = new URLSearchParams(raw.startsWith("?") ? raw : `?${raw}`);
  const id = params.get("verifyGuard")?.trim() ?? "";
  return id.length > 0 ? id : null;
}

/**
 * Builds a strictly sanitized public badge payload from a local Guard record.
 * Uses an explicit allowlist so sensitive fields (NIN, NSSF, phone, PIN, pay) can never leak.
 */
export function toPublicGuardBadgePayload(
  guard: Guard,
  companyName: string = `${brand.name} (${brand.module.name})`,
): GuardBadgePublicPayload {
  const vetting = guard.policeVettingStatus ?? "PENDING";
  const active = Boolean(guard.active);
  return {
    guardId: guard.id,
    verified: active && vetting === "VERIFIED",
    active,
    name: guard.name,
    forceNumber: guard.badgeForceId || "—",
    specialization: formatSpecialization(guard.specialization),
    careerRank: formatCareerRank(guard.role),
    vettingStatus: vetting,
    companyName,
  };
}

/**
 * Normalizes the response of `supabase.rpc('verify_guard_badge', { p_guard_id })`
 * into an explicit allowlisted public payload.
 */
export function normalizeRpcGuardBadgePayload(
  raw: unknown,
  fallbackGuardId: string,
): GuardBadgePublicPayload | null {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;

  const name = typeof r.full_name === "string"
    ? r.full_name
    : typeof r.name === "string"
      ? r.name
      : "";
  if (!name) return null;

  const active = Boolean(r.is_active ?? r.active ?? false);
  const rawVetting = String(r.police_vetting_status ?? r.vetting_status ?? r.vettingStatus ?? "PENDING").toUpperCase();
  const vettingStatus: "VERIFIED" | "PENDING" | "EXPIRED" =
    rawVetting === "VERIFIED" || rawVetting === "EXPIRED" ? rawVetting : "PENDING";
  const verified = r.verified !== undefined ? Boolean(r.verified) : active && vettingStatus === "VERIFIED";

  return {
    guardId: String(r.guard_id ?? r.id ?? fallbackGuardId),
    verified,
    active,
    name,
    forceNumber: String(r.force_number ?? r.badge_force_id ?? r.forceNumber ?? "—"),
    specialization: formatSpecialization(String(r.specialization ?? "UNARMED")),
    careerRank: formatCareerRank(String(r.career_rank ?? r.careerRank ?? r.role ?? "GUARD")),
    vettingStatus,
    companyName: String(r.company_name ?? r.companyName ?? `${brand.name} (${brand.module.name})`),
  };
}
