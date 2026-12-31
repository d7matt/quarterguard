/**
 * Deployment Roster & Parade Board Component
 * Shows tonight's parade status, list of sites with assigned guard + standby pool,
 * and one-tap "Assign Standby Replacement" when a post is empty or a guard is absent.
 */

import { useEffect, useState, useCallback } from "react";
import type { RosterAssignment, Site, Guard, K9Unit } from "../../types/domain";
import { listSites } from "../../storage/repositories/sites";
import { listGuards } from "../../storage/repositories/guards";
import { listRosterAssignments } from "../../storage/repositories/roster";
import { getDatabase } from "../../storage/db";
import { checkK9DeploymentEligibility } from "../../lib/k9";
import { generateRosterForDate, assignStandbyReplacement, checkParadeStatus, checkFatigueRisk, checkDeploymentEligibility, determineShiftType } from "../../lib/roster";
import { formatKampalaDate } from "../../lib/time";
import { logAuditEvent } from "../../lib/audit";
import { GuardLookupInput } from "../common/GuardLookupInput";

export function DeploymentRoster() {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [rosters, setRosters] = useState<RosterAssignment[]>([]);
  const [k9Units, setK9Units] = useState<K9Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [standbyReplacementGuardId, setStandbyReplacementGuardId] = useState<string | null>(null);
  const [fatigueWarning, setFatigueWarning] = useState<string | null>(null);
  const [k9Warning, setK9Warning] = useState<string | null>(null);
  // Compliance override state (V4 Wave 1): a guard whose vetting is expired/pending
  // can only be assigned via an explicit Manager Compliance Override with a reason.
  const [pendingOverrideGuardId, setPendingOverrideGuardId] = useState<string | null>(null);
  const [rosterIdToOverride, setRosterIdToOverride] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overriddenGuardIds, setOverriddenGuardIds] = useState<Set<string>>(new Set());

  const todayStr = formatKampalaDate();
  const [activeShift, setActiveShift] = useState<"DAY" | "NIGHT">(() => determineShiftType(new Date()));

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const sList = await listSites();
      const gList = await listGuards();
      const db = await getDatabase();
      const dogsList = await db.k9Units.toArray();
      let rList = await listRosterAssignments();

      const hasShiftRoster = rList.some(
        (r) => r.shiftDate === todayStr && r.shiftType === activeShift,
      );
      if (!hasShiftRoster && sList.some((s) => s.active)) {
        const generated = await generateRosterForDate(todayStr, activeShift);
        if (generated.length > 0) {
          rList = await listRosterAssignments();
        }
      }

      setSites(sList);
      setGuards(gList);
      setK9Units(dogsList);
      setRosters(rList);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load roster data.");
    } finally {
      setLoading(false);
    }
  }, [todayStr, activeShift]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCheckParade() {
    try {
      await checkParadeStatus(new Date());
      await loadData();
      setSuccessMsg("Parade status checked & evaluated successfully.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to check parade.");
    }
  }

  async function handleGuardSelect(guardId: string | null) {
    setStandbyReplacementGuardId(guardId);
    setPendingOverrideGuardId(null);
    setRosterIdToOverride(null);
    setOverrideReason("");
    setFatigueWarning(null);
    setK9Warning(null);
    if (guardId) {
      const risk = await checkFatigueRisk(guardId, todayStr, activeShift);
      if (risk.warning) {
        setFatigueWarning("⚠️ Fatigue Alert: Guard worked the preceding 12-hour shift. Assigning here will result in 24h+ continuous duty.");
      }
      const selectedGuard = guards.find((g) => g.id === guardId);
      if (selectedGuard?.specialization === 'K9_HANDLER') {
        const pairedDog = k9Units.find((d) => d.isActive && d.assignedHandlerId === guardId);
        if (pairedDog) {
          const check = checkK9DeploymentEligibility(pairedDog, todayStr);
          if (!check.eligible) {
            setK9Warning(`${check.reason} (${pairedDog.dogCode} · ${pairedDog.dogName})`);
          }
        }
      }
    }
  }

  async function handleAssignStandby(rosterId: string) {
    if (!standbyReplacementGuardId) {
      setError("Please select a replacement guard first.");
      return;
    }

    const guard = guards.find((g) => g.id === standbyReplacementGuardId);
    if (!guard) {
      setError("Replacement guard not found.");
      return;
    }

    const eligibility = checkDeploymentEligibility(guard);

    // If already overridden this session, proceed without re-prompting.
    if (overriddenGuardIds.has(guard.id)) {
      setError(null);
      await assignStandbyReplacement(rosterId, standbyReplacementGuardId);
      await loadData();
      setStandbyReplacementGuardId(null);
      setFatigueWarning(null);
      setSuccessMsg("Standby replacement assigned (compliance override on file).");
      return;
    }

    if (!eligibility.eligible) {
      // Block normal assignment: require explicit Manager Compliance Override.
      setPendingOverrideGuardId(guard.id);
      setRosterIdToOverride(rosterId);
      setOverrideReason("");
      return;
    }

    try {
      setError(null);
      await assignStandbyReplacement(rosterId, standbyReplacementGuardId);
      await loadData();
      setStandbyReplacementGuardId(null);
      setFatigueWarning(null);
      setSuccessMsg("Standby replacement assigned successfully.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to assign standby replacement.");
    }
  }

  async function handleConfirmOverride(rosterId: string) {
    if (!pendingOverrideGuardId || !overrideReason.trim()) {
      setError("A written reason is required for a Manager Compliance Override.");
      return;
    }
    const guard = guards.find((g) => g.id === pendingOverrideGuardId);
    if (!guard) {
      setError("Replacement guard not found.");
      return;
    }
    try {
      setError(null);
      logAuditEvent("COMPLIANCE_OVERRIDE", {
        actor: guard.id,
        reason: overrideReason.trim(),
        meta: { rosterId, guardName: guard.name, badgeForceId: guard.badgeForceId },
      });
      setOverriddenGuardIds((prev) => new Set([...prev, guard.id]));
      await assignStandbyReplacement(rosterId, pendingOverrideGuardId);
      await loadData();
      setStandbyReplacementGuardId(null);
      setPendingOverrideGuardId(null);
      setOverrideReason("");
      setFatigueWarning(null);
      setSuccessMsg("Standby replacement assigned via Manager Compliance Override (logged).");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to assign standby replacement.");
    }
  }

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading Deployment Roster...</div>;
  }

  const activeSites = sites.filter((s) => s.active);
  const standbyGuards = guards.filter((g) => g.active && g.standbyAvailable);

  const shiftRosters = rosters.filter((r) => r.shiftDate === todayStr && r.shiftType === activeShift);
  const coveredCount = shiftRosters.filter((r) => r.status === 'CLOCKED_IN' || r.status === 'REPLACED').length;
  const lateCount = shiftRosters.filter((r) => r.status === 'LATE').length;
  const emptyCount = shiftRosters.filter((r) => r.status === 'ABSENT' || r.status === 'SCHEDULED').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
        <div>
          <h2 className="text-xl font-bold text-navy-950">Deployment Roster & Parade Board</h2>
          <p className="text-sm text-slate-500">Shift Date: {todayStr} ({activeShift === 'DAY' ? 'Day Shift' : 'Night Shift'} · EAT)</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveShift('DAY')}
            className={`rounded-2xl px-3 py-2 text-xs font-semibold border transition ${activeShift === 'DAY' ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-300'}`}
          >
            Day
          </button>
          <button
            type="button"
            onClick={() => setActiveShift('NIGHT')}
            className={`rounded-2xl px-3 py-2 text-xs font-semibold border transition ${activeShift === 'NIGHT' ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-300'}`}
          >
            Night
          </button>
          <button
            onClick={handleCheckParade}
            className="rounded-2xl bg-slate-900 text-white px-4 py-2 text-sm font-semibold hover:bg-slate-800 transition"
          >
            Run Parade Check
          </button>
        </div>
      </div>

      {error && <div className="p-4 rounded-2xl bg-rose-50 text-rose-700 text-sm font-medium">{error}</div>}
      {successMsg && <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 text-sm font-medium">{successMsg}</div>}
      {fatigueWarning && <div className="p-4 rounded-2xl bg-amber-50 text-amber-700 text-sm font-bold border border-amber-200">{fatigueWarning}</div>}
      {k9Warning && <div className="p-4 rounded-2xl bg-rose-50 text-rose-800 text-sm font-bold border border-rose-200">{k9Warning}</div>}

      {pendingOverrideGuardId && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
          <h4 className="text-sm font-bold text-rose-800 mb-2">🚫 Ineligible — Vetting Expired/Pending</h4>
          <p className="text-xs text-rose-700 mb-3">
            The selected replacement guard's police vetting is not current. Normal
            assignment is blocked. To proceed, enter a written Manager Compliance
            Override reason below.
          </p>
          <form onSubmit={(e) => { e.preventDefault(); handleConfirmOverride(rosterIdToOverride ?? ""); }} className="space-y-2">
            <label className="block text-xs font-medium text-rose-700">Override reason (required)</label>
            <textarea
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g. Approved by Ops Manager for emergency relief — vetting renewal scheduled"
              className="w-full rounded-lg border border-rose-200 p-2 text-sm"
              rows={2}
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={!overrideReason.trim()}
                className="flex-1 rounded-lg bg-rose-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-rose-700 transition shadow-sm"
              >
                Confirm Manager Compliance Override
              </button>
              <button
                type="button"
                onClick={() => { setPendingOverrideGuardId(null); setOverrideReason(""); }}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white p-3 rounded-2xl shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide leading-tight">Covered Posts</p>
          <p className="text-xl sm:text-3xl font-bold text-emerald-700 mt-1">{coveredCount}</p>
        </div>
        <div className="bg-white p-3 rounded-2xl shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide leading-tight">Late Arrivals</p>
          <p className="text-xl sm:text-3xl font-bold text-amber-700 mt-1">{lateCount}</p>
        </div>
        <div className="bg-white p-3 rounded-2xl shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide leading-tight">Empty / Absent</p>
          <p className="text-xl sm:text-3xl font-bold text-red-700 mt-1">{emptyCount}</p>
        </div>
      </div>

      {/* V5.4.0: Responsive: on < 640px screens, stack cards vertically in a single column */}
      <div className="rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h3 className="text-lg font-bold text-navy-950">Active Sites Deployment</h3>
            <p className="text-sm text-slate-600">Assigned guards and standby relief pool</p>
          </div>
          <div className="text-xs font-semibold px-3 py-1.5 bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-full">
            Standby Pool: {standbyGuards.length}
          </div>
        </div>

        <div className="p-4 space-y-3">
          <GuardLookupInput
            label="Select Replacement Guard"
            siteId={null}
            value={standbyReplacementGuardId ?? null}
            onChange={handleGuardSelect}
          />
        </div>

        <div className="divide-y divide-slate-100 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/50 text-slate-500 font-semibold text-xs uppercase tracking-wider">
                <th className="p-4">Site & Client</th>
                <th className="p-4">Assigned Guard</th>
                <th className="p-4">Status</th>
                <th className="p-4">Minutes Late</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeSites.map((site) => {
                const roster = shiftRosters.find((r) => r.siteId === site.id);
                const assignedGuard = guards.find((g) => g.id === roster?.assignedGuardId);
                const status = roster?.status || 'SCHEDULED';

                return (
                  <tr key={site.id} className="hover:bg-slate-50/50 transition">
                    <td className="p-4">
                      <p className="font-bold text-navy-950">{site.name}</p>
                      <p className="text-xs text-slate-500">
                        {site.clientName} ({site.areaZone})
                        {site.requiredSpecialization && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            Requires: {site.requiredSpecialization}
                          </span>
                        )}
                      </p>
                    </td>
                    <td className="p-4 font-medium text-slate-700">
                      {assignedGuard ? (
                        <>
                          {assignedGuard.name} ({assignedGuard.badgeForceId})
                          <br />
                          {assignedGuard.specialization && (
                            <span className="text-xs uppercase font-bold text-emerald-700">
                              {assignedGuard.specialization}
                            </span>
                          )}
                          <br />
                          <span className={`text-[10px] uppercase font-semibold tracking-wider ${
                            assignedGuard.policeVettingStatus === 'VERIFIED'
                              ? 'text-emerald-600'
                              : assignedGuard.policeVettingStatus === 'PENDING'
                              ? 'text-amber-600'
                              : 'text-rose-600'
                          }`}>
                            {assignedGuard.policeVettingStatus ?? 'PENDING'}
                          </span>
                          {site.requiredSpecialization && assignedGuard.specialization === 'UNARMED' && ['ARMED', 'K9_HANDLER', 'VIP_CPO'].includes(site.requiredSpecialization) && (
                            <div className="text-[10px] text-rose-600 font-bold bg-rose-50 p-1 mt-1 rounded">
                              ⚠️ Requires {site.requiredSpecialization}
                            </div>
                          )}
                          {(assignedGuard.specialization === 'K9_HANDLER' || site.requiredSpecialization === 'K9_HANDLER') && (() => {
                            const pairedDog = k9Units.find(
                              (d) => d.isActive && (d.assignedHandlerId === assignedGuard.id || d.assignedSiteId === site.id),
                            );
                            if (!pairedDog) return null;
                            const k9Check = checkK9DeploymentEligibility(pairedDog, todayStr);
                            if (k9Check.eligible) return null;
                            return (
                              <div className="text-[10px] text-rose-700 font-bold bg-rose-50 border border-rose-200 p-1 mt-1 rounded">
                                {k9Check.reason} ({pairedDog.dogCode})
                              </div>
                            );
                          })()}
                        </>
                      ) : 'Unassigned'}
                    </td>
                    <td className="p-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${
                        status === 'CLOCKED_IN' ? 'bg-emerald-50 text-emerald-800' :
                        status === 'LATE' ? 'bg-amber-50 text-amber-800' :
                        status === 'REPLACED' ? 'bg-slate-100 text-navy-950' :
                        status === 'ABSENT' ? 'bg-red-50 text-red-800' :
                        'bg-slate-100 text-slate-700'
                      }`}>
                        {status}
                      </span>
                    </td>
                    <td className="p-4 text-slate-600 font-mono">
                      {roster?.minutesLate ? `${roster.minutesLate}m` : '-'}
                    </td>
                    <td className="p-4 text-right">
                      {roster && (status === 'ABSENT' || status === 'SCHEDULED' || status === 'LATE') && (
                        <button
                          type="button"
                          onClick={() => handleAssignStandby(roster.id)}
                          className="min-h-[48px] rounded-xl bg-navy-950 text-white px-3 py-2 text-xs font-semibold hover:bg-navy-900 transition shadow-sm"
                        >
                          Assign Standby
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
