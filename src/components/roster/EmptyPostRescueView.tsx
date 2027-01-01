import { useEffect, useMemo, useState } from "react";
import type { CheckInLog, Guard, RosterAssignment, Site } from "../../types/domain";
import { findEmptyPostsForRescue } from "../../lib/rescue";
import { logFallbackPhoneArrival } from "../../lib/fallbackPhone";
import { formatKampalaDate } from "../../lib/time";
import { createRosterAssignment, updateRosterAssignment } from "../../storage/repositories/roster";
import { logAuditEvent } from "../../lib/audit";
import { syncAll } from "../../storage/cloudSync";
import { getAuthContext } from "../../lib/auth";
import { listSites, listLogs, listGuards, listRosterAssignments } from "../../storage/dataService";
import { LoadingState } from "../LoadingState";

type EmptyPostRescueViewProps = {
  onBack: () => void;
};

export function EmptyPostRescueView({ onBack }: EmptyPostRescueViewProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [rosters, setRosters] = useState<RosterAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState(false);
  const [selectedGuardByAssignment, setSelectedGuardByAssignment] = useState<Record<string, string>>({});
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [loggingFallbackId, setLoggingFallbackId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const auth = getAuthContext();
  const role = auth?.membership?.role;
  const isGuardOrClient = role === "GUARD" || role === "CLIENT";

  useEffect(() => {
    let active = true;
    async function loadData() {
      setLoading(true);
      try {
        const [s, l, g, r] = await Promise.all([
          listSites(),
          listLogs(),
          listGuards(),
          listRosterAssignments(),
        ]);
        if (active) {
          setSites(s);
          setLogs(l);
          setGuards(g);
          setRosters(r);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadData();
    return () => { active = false; };
  }, []);

  const emptyPosts = useMemo(
    () => findEmptyPostsForRescue(sites, rosters, logs, guards, new Date(), { preview }),
    [sites, rosters, logs, guards, preview],
  );

  if (isGuardOrClient) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBack} className="h-10 w-10 shrink-0 rounded-xl bg-slate-100 text-navy-950 text-xl font-bold flex items-center justify-center" aria-label="Back">←</button>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">18:15 Empty Post Rescue</p>
            <p className="text-lg font-bold text-navy-950">Access Restricted</p>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-slate-500">
          This view is only available to managers and directors.
        </div>
      </div>
    );
  }

  if (loading) return <LoadingState label="Loading rescue data" />;

  async function handleDispatch(assignmentId: string, site: Site, guardId: string) {
    const guard = guards.find((g) => g.id === guardId);
    if (!guard) return;
    setDispatchingId(assignmentId);
    setNotice(null);
    try {
      if (assignmentId.startsWith("unassigned-")) {
        const item = emptyPosts.find((p) => p.assignment.id === assignmentId);
        await createRosterAssignment({
          siteId: site.id,
          shiftDate: item?.shiftDate ?? formatKampalaDate(),
          shiftType: item?.shiftType ?? "NIGHT",
          assignedGuardId: guard.id,
          standbyGuardId: guard.id,
          status: "REPLACED",
        });
      } else {
        await updateRosterAssignment(assignmentId, {
          assignedGuardId: guard.id,
          standbyGuardId: guard.id,
          status: "REPLACED",
        });
      }
      logAuditEvent("STANDBY_RESCUE", {
        actor: auth?.email ?? role ?? "MANAGER",
        reason: `Dispatched standby guard ${guard.name} to uncovered post ${site.name}`,
        meta: { assignmentId, siteId: site.id, siteName: site.name, guardId: guard.id, guardName: guard.name, preview },
      });
      void syncAll().catch(() => {});
      setNotice(`Dispatched ${guard.name} to ${site.name}. Sync queued.`);
      // Refresh data after dispatch
      const [s, l, g, r] = await Promise.all([listSites(), listLogs(), listGuards(), listRosterAssignments()]);
      setSites(s); setLogs(l); setGuards(g); setRosters(r);
    } catch (err: any) {
      setNotice(`Failed to dispatch: ${err?.message ?? err}`);
    } finally {
      setDispatchingId(null);
    }
  }

  async function handleFallbackPhone(assignmentId: string, site: Site, assignedGuardId: string) {
    const guard = guards.find((g) => g.id === assignedGuardId && g.active);
    const fallbackGuardId = guard?.id ?? assignedGuardId;
    const fallbackGuardName = guard?.name ?? (assignedGuardId === "unassigned" ? "On-post Guard" : assignedGuardId);
    setLoggingFallbackId(assignmentId);
    setNotice(null);
    try {
      await logFallbackPhoneArrival({
        siteId: site.id,
        siteName: site.name,
        guardId: fallbackGuardId,
        guardName: fallbackGuardName,
        loggedById: auth?.userId ?? role ?? "control-room",
        loggedByName: auth?.email ?? role ?? "Control Room",
        callerPhone: guard?.personalPhone ?? guard?.phone,
      });
      void syncAll().catch(() => {});
      setNotice(`Kabiriti Flash / SMS arrival logged for ${site.name} (OB entry created).`);
      // Refresh data after logging
      const [s, l, g, r] = await Promise.all([listSites(), listLogs(), listGuards(), listRosterAssignments()]);
      setSites(s); setLogs(l); setGuards(g); setRosters(r);
    } catch (err: any) {
      setNotice(`Failed to log fallback arrival: ${err?.message ?? err}`);
    } finally {
      setLoggingFallbackId(null);
    }
  }

  const hasAlerts = emptyPosts.length > 0;

  return (
    <div className="space-y-4">
      {/* Back button and header */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="h-10 w-10 shrink-0 rounded-xl bg-slate-100 text-navy-950 text-xl font-bold flex items-center justify-center"
          aria-label="Back"
        >
          ←
        </button>
        <div className="min-w-0">
          <p className={`text-xs font-bold uppercase tracking-wide ${hasAlerts ? "text-red-700" : "text-slate-500"}`}>
            18:15 Empty Post Rescue
          </p>
          <p className={`text-lg font-bold ${hasAlerts ? "text-red-950" : "text-navy-950"}`}>
            {emptyPosts.length} Uncovered Post{emptyPosts.length === 1 ? "" : "s"} Need Standby
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setPreview((p) => !p)}
        className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition min-h-[36px] w-full ${
          preview
            ? "bg-navy-950 text-white border-navy-950"
            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
        }`}
      >
        {preview ? "Preview Rescue Check: ON" : "Preview Rescue Check"}
      </button>

      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {emptyPosts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
          <p className="text-xs text-slate-500">
            {preview
              ? "Every active site with a scheduled shift has a check-in or handover recorded."
              : "Checks trigger automatically at 18:15 (night) and 06:30 (day). Use Preview Rescue Check to inspect anytime."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {emptyPosts.map((item) => {
            const topCandidate = item.rankedStandbyGuards[0];
            const chosenId = selectedGuardByAssignment[item.assignment.id] ?? topCandidate?.guard.id ?? "";
            const chosenRank = item.rankedStandbyGuards.find((r) => r.guard.id === chosenId) ?? topCandidate;

            return (
              <div
                key={item.assignment.id}
                className="rounded-xl border border-red-200 bg-white p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-navy-950">{item.site.name}</p>
                    <p className="text-xs text-slate-600">
                      {item.shiftType} shift ({item.shiftStartTime}) • {item.minutesPastStart}m since start • {item.site.areaZone}
                    </p>
                  </div>
                  <span className="rounded-full bg-red-100 text-red-800 px-2 py-0.5 text-[11px] font-bold shrink-0">
                    UNMANNED
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loggingFallbackId === item.assignment.id}
                    onClick={() => void handleFallbackPhone(item.assignment.id, item.site, item.assignment.assignedGuardId)}
                    className="rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 px-3 py-1.5 text-xs font-semibold disabled:opacity-50 min-h-[36px]"
                  >
                    {loggingFallbackId === item.assignment.id ? "Logging…" : "Log Kabiriti Flash / SMS Arrival"}
                  </button>
                </div>

                {item.rankedStandbyGuards.length === 0 ? (
                  <p className="text-xs font-medium text-amber-800 bg-amber-50 rounded-lg px-2.5 py-2 border border-amber-200">
                    No eligible, active, non-fatigued standby guards available.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                      <select
                        value={chosenId}
                        onChange={(e) =>
                          setSelectedGuardByAssignment((prev) => ({
                            ...prev,
                            [item.assignment.id]: e.target.value,
                          }))
                        }
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-navy-950"
                      >
                        {item.rankedStandbyGuards.map((r) => (
                          <option key={r.guard.id} value={r.guard.id}>
                            {r.guard.name} ({r.guard.badgeForceId}) — {r.matchReasons.join(", ") || "Available Standby"}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!chosenId || dispatchingId === item.assignment.id}
                        onClick={() => void handleDispatch(item.assignment.id, item.site, chosenId)}
                        className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-3.5 py-2 text-xs font-bold shadow-sm disabled:opacity-50 min-h-[40px] shrink-0"
                      >
                        {dispatchingId === item.assignment.id ? "Dispatching…" : "Dispatch Standby Guard"}
                      </button>
                    </div>
                    {chosenRank && chosenRank.matchReasons.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {chosenRank.matchReasons.map((reason) => (
                          <span
                            key={reason}
                            className="rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold"
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
