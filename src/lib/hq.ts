import type { HqCompanyOverviewRow } from "../types/domain";
import type { AuthContext } from "./auth";

export type PilotAdoptionStatus =
  | "Active"
  | "Needs Onboarding Call"
  | "Ready to Invoice";

export interface HqPulseMetrics {
  totalActivePsos: number;
  totalPilots: number;
  totalBillablePosts: number;
  projectedMrrUgx: number;
  totalOverdueBalanceUgx: number;
  patrolVolume24h: number;
  incidentVolume24h: number;
}

/** Strictly allow HQ Console access only when isPlatformAdmin === true. */
export function canAccessHqConsole(auth: Pick<AuthContext, "isPlatformAdmin"> | null | undefined): boolean {
  return auth?.isPlatformAdmin === true;
}

/** Returns true when a company overview row is on a 14-night pilot plan. */
export function isPilotCompany(row: Pick<HqCompanyOverviewRow, "planName">): boolean {
  return row.planName.trim().toUpperCase().includes("PILOT");
}

/** Compute days remaining until expiry (negative when overdue, 0 if missing). */
export function getPilotDaysRemaining(expiresAt: string | null, nowMs: number = Date.now()): number {
  if (!expiresAt) return 0;
  const expiryMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryMs)) return 0;
  return Math.ceil((expiryMs - nowMs) / (1000 * 60 * 60 * 24));
}

/** Classify a 14-night pilot company's adoption status. */
export function classifyPilotAdoption(
  row: Pick<HqCompanyOverviewRow, "sitesCount" | "patrols24h" | "expiresAt">,
  nowMs: number = Date.now(),
): PilotAdoptionStatus {
  const daysRemaining = getPilotDaysRemaining(row.expiresAt, nowMs);
  if (row.sitesCount === 0 || (row.patrols24h === 0 && daysRemaining <= 11)) {
    return "Needs Onboarding Call";
  }
  if (daysRemaining <= 4 && (row.sitesCount > 0 || row.patrols24h > 0)) {
    return "Ready to Invoice";
  }
  return "Active";
}

/** Compute the 6 executive pulse metrics from company overview rows. */
export function computeHqPulseMetrics(rows: HqCompanyOverviewRow[]): HqPulseMetrics {
  let totalActivePsos = 0;
  let totalPilots = 0;
  let totalBillablePosts = 0;
  let projectedMrrUgx = 0;
  let totalOverdueBalanceUgx = 0;
  let patrolVolume24h = 0;
  let incidentVolume24h = 0;

  for (const row of rows) {
    const isPilot = isPilotCompany(row);
    if (isPilot) {
      totalPilots += 1;
    }
    if (row.status === "ACTIVE" && !isPilot) {
      totalActivePsos += 1;
    }

    // Billable posts are non-pilot active posts (not suspended).
    if (!isPilot && row.status !== "SUSPENDED") {
      const billable = Math.max(0, row.activePosts);
      totalBillablePosts += billable;
      projectedMrrUgx += billable * Math.max(0, row.monthlyRatePerPostUgx);
    }

    if (row.balanceUgx > 0) {
      totalOverdueBalanceUgx += row.balanceUgx;
    }

    patrolVolume24h += Math.max(0, row.patrols24h);
    incidentVolume24h += Math.max(0, row.incidents24h);
  }

  return {
    totalActivePsos,
    totalPilots,
    totalBillablePosts,
    projectedMrrUgx,
    totalOverdueBalanceUgx,
    patrolVolume24h,
    incidentVolume24h,
  };
}

/** Build a ready-to-copy SQL snippet to link a new PSO Managing Director email. */
export function buildDirectorInviteSql(companyId: string, directorEmail: string): string {
  const safeEmail = directorEmail.trim().toLowerCase().replace(/'/g, "''");
  const safeCompanyId = companyId.trim().replace(/'/g, "''");
  return `-- Run in Supabase SQL Editor after the Director signs up in Auth
INSERT INTO public.user_memberships (user_id, company_id, role, is_platform_admin)
SELECT id, '${safeCompanyId}', 'DIRECTOR', false
FROM auth.users
WHERE lower(email) = '${safeEmail}'
ON CONFLICT (user_id) DO UPDATE
  SET company_id = EXCLUDED.company_id,
      role = 'DIRECTOR';`;
}

export function formatUgx(amount: number): string {
  return `${Math.round(amount).toLocaleString()} UGX`;
}
