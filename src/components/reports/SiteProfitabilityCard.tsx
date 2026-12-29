import { useMemo } from "react";
import type { RosterAssignment, ShiftType, Site } from "../../types/domain";
import { getAuthContext } from "../../lib/auth";
import { formatKampalaDate } from "../../lib/time";

export const DEFAULT_GUARD_WAGE_COST_UGX = 350000;
export const DEFAULT_KIT_OVERHEAD_UGX = 35000;

export type MarginHealth = "HEALTHY" | "LOW_MARGIN" | "LOSS";

export interface SiteProfitabilityRow {
  siteId: string;
  siteName: string;
  clientName: string;
  monthlyRevenueUgx: number;
  assignedGuardsCount: number;
  wageCostPerGuardUgx: number;
  totalWageCostUgx: number;
  doubleShiftCount: number;
  overtimeCostUgx: number;
  kitOverheadUgx: number;
  totalCostUgx: number;
  netMarginUgx: number;
  netMarginPercent: number;
  health: MarginHealth;
}

function nextShiftKey(shiftDate: string, shiftType: ShiftType): { shiftDate: string; shiftType: ShiftType } {
  if (shiftType === "DAY") {
    return { shiftDate, shiftType: "NIGHT" };
  }
  const [y, m, d] = shiftDate.split("-").map(Number);
  const next = new Date(y, m - 1, d);
  next.setDate(next.getDate() + 1);
  const ny = next.getFullYear();
  const nm = String(next.getMonth() + 1).padStart(2, "0");
  const nd = String(next.getDate()).padStart(2, "0");
  return { shiftDate: `${ny}-${nm}-${nd}`, shiftType: "DAY" };
}

/**
 * Pure contract profitability calculator per active site for a given YYYY-MM month.
 * Net Margin = Monthly Revenue - (Assigned Guards × Wage Cost + Double-Shift Overtime + Kit Overhead).
 */
export function computeSiteProfitability(
  sites: Site[],
  rosterAssignments: RosterAssignment[],
  monthPrefix: string,
): SiteProfitabilityRow[] {
  const monthRosters = rosterAssignments.filter((r) => r.shiftDate.startsWith(monthPrefix));

  return sites
    .filter((s) => s.active)
    .map((site) => {
      const siteRosters = monthRosters.filter((r) => r.siteId === site.id);
      const uniqueGuardIds = new Set(
        siteRosters
          .map((r) => r.assignedGuardId)
          .filter((id) => Boolean(id) && id !== "unassigned"),
      );

      const assignedGuardsCount = uniqueGuardIds.size;
      const wageCostPerGuardUgx = site.monthlyGuardWageCostUgx ?? DEFAULT_GUARD_WAGE_COST_UGX;
      const kitOverheadUgx = site.monthlyKitOverheadUgx ?? DEFAULT_KIT_OVERHEAD_UGX;
      const monthlyRevenueUgx = site.monthlyRateUgx ?? 0;

      // Double-shift overtime: count consecutive DAY→NIGHT or NIGHT→next-DAY worked shifts per guard.
      const workedShifts = siteRosters.filter(
        (r) => r.status === "CLOCKED_IN" || r.status === "LATE" || r.status === "REPLACED",
      );
      const workedLookup = new Set(workedShifts.map((r) => `${r.assignedGuardId}|${r.shiftDate}|${r.shiftType}`));

      let doubleShiftCount = 0;
      for (const r of workedShifts) {
        const next = nextShiftKey(r.shiftDate, r.shiftType);
        if (workedLookup.has(`${r.assignedGuardId}|${next.shiftDate}|${next.shiftType}`)) {
          doubleShiftCount += 1;
        }
      }

      const overtimeRatePerDoubleShift = Math.round((wageCostPerGuardUgx / 30) * 1.5);
      const overtimeCostUgx = doubleShiftCount * overtimeRatePerDoubleShift;
      const totalWageCostUgx = assignedGuardsCount * wageCostPerGuardUgx;
      const totalCostUgx = totalWageCostUgx + overtimeCostUgx + kitOverheadUgx;
      const netMarginUgx = monthlyRevenueUgx - totalCostUgx;
      const netMarginPercent =
        monthlyRevenueUgx > 0
          ? Math.round((netMarginUgx / monthlyRevenueUgx) * 100)
          : totalCostUgx > 0
            ? -100
            : 0;

      let health: MarginHealth = "HEALTHY";
      if (netMarginUgx < 0) health = "LOSS";
      else if (netMarginPercent < 15) health = "LOW_MARGIN";

      return {
        siteId: site.id,
        siteName: site.name,
        clientName: site.clientName,
        monthlyRevenueUgx,
        assignedGuardsCount,
        wageCostPerGuardUgx,
        totalWageCostUgx,
        doubleShiftCount,
        overtimeCostUgx,
        kitOverheadUgx,
        totalCostUgx,
        netMarginUgx,
        netMarginPercent,
        health,
      };
    })
    .sort((a, b) => a.netMarginUgx - b.netMarginUgx); // Surface loss-making contracts first
}

type SiteProfitabilityCardProps = {
  sites: Site[];
  rosters: RosterAssignment[];
  monthPrefix?: string;
};

export function SiteProfitabilityCard({ sites, rosters, monthPrefix }: SiteProfitabilityCardProps) {
  const auth = getAuthContext();
  const role = auth?.membership?.role;

  // Strictly visible to DIRECTOR and REGIONAL_MANAGER only — never GUARD or CLIENT.
  const canView = role === "DIRECTOR" || role === "REGIONAL_MANAGER";
  const effectiveMonth = monthPrefix || formatKampalaDate().slice(0, 7);

  const rows = useMemo(
    () => (canView ? computeSiteProfitability(sites, rosters, effectiveMonth) : []),
    [canView, sites, rosters, effectiveMonth],
  );

  if (!canView) return null;

  const totalRevenue = rows.reduce((s, r) => s + r.monthlyRevenueUgx, 0);
  const totalCost = rows.reduce((s, r) => s + r.totalCostUgx, 0);
  const totalMargin = totalRevenue - totalCost;
  const totalMarginPct = totalRevenue > 0 ? Math.round((totalMargin / totalRevenue) * 100) : 0;

  return (
    <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-navy-950">Profit per Site &amp; Contract Margins</h3>
          <p className="text-xs text-slate-500">
            Director &amp; Regional Manager only • {effectiveMonth} • Revenue − (Guards × Wage + Double-Shift OT + Kit Overhead)
          </p>
        </div>
        <div
          className={`rounded-2xl px-4 py-2 text-right border ${
            totalMargin < 0
              ? "bg-red-50 border-red-200 text-red-900"
              : totalMarginPct < 15
                ? "bg-amber-50 border-amber-200 text-amber-900"
                : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wide">Portfolio Net Margin</p>
          <p className="text-sm font-black font-mono">
            {totalMargin.toLocaleString()} UGX ({totalMarginPct}%)
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No active sites configured yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider">
                <th className="p-2.5">Site / Client</th>
                <th className="p-2.5 text-right">Revenue</th>
                <th className="p-2.5 text-right">Wages</th>
                <th className="p-2.5 text-right">OT</th>
                <th className="p-2.5 text-right">Kit</th>
                <th className="p-2.5 text-right">Net Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const rowClass =
                  row.health === "LOSS"
                    ? "bg-red-50/70"
                    : row.health === "LOW_MARGIN"
                      ? "bg-amber-50/70"
                      : "";
                const marginClass =
                  row.health === "LOSS"
                    ? "text-red-700 font-bold"
                    : row.health === "LOW_MARGIN"
                      ? "text-amber-700 font-bold"
                      : "text-emerald-700 font-bold";

                return (
                  <tr key={row.siteId} className={rowClass}>
                    <td className="p-2.5">
                      <p className="font-bold text-navy-950">{row.siteName}</p>
                      <p className="text-[11px] text-slate-500">
                        {row.clientName} • {row.assignedGuardsCount} guard{row.assignedGuardsCount === 1 ? "" : "s"}
                      </p>
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {row.monthlyRevenueUgx > 0 ? (
                        row.monthlyRevenueUgx.toLocaleString()
                      ) : (
                        <span className="text-amber-700 font-sans font-semibold">Rate not set</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {row.totalWageCostUgx.toLocaleString()}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {row.overtimeCostUgx.toLocaleString()}
                      {row.doubleShiftCount > 0 && (
                        <span className="block text-[10px] text-amber-700">({row.doubleShiftCount}× dbl)</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {row.kitOverheadUgx.toLocaleString()}
                    </td>
                    <td className={`p-2.5 text-right font-mono ${marginClass}`}>
                      {row.netMarginUgx.toLocaleString()}
                      <span className="block text-[10px]">{row.netMarginPercent}%</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
