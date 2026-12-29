/**
 * Resident-Safe Visitor & Delivery Gate Log (V4 Wave 2).
 *
 * - Fast check-in from Command Hub / Check-In.
 * * Host phone is stored masked only (first 3 + **** + last 3) — raw resident
 *   phone numbers are never exposed to routine guard views.
 * - Active visitors list with 1-tap Sign Out.
 * - Automatic Overstay Alert (> 4 hours on site).
 * - Daily summary rendered inline for inclusion in ClientReportView.
 */

import { useCallback, useEffect, useState } from "react";
import type { TabId } from "../../brand";
import type { VisitorLog } from "../../types/domain";
import { maskHostPhone, isVisitorOverstayed } from "../../types/domain";
import { formatKampalaDate } from "../../lib/time";
import {
  listVisitorLogs,
  listActiveVisitorLogs,
  createVisitorLog,
  signOutVisitor,
} from "../../storage/repositories/visitor";
import { listSites } from "../../storage/dataService";
import { ScreenHeader } from "../ScreenHeader";
import { EmptyState } from "../EmptyState";

type VisitType = "VISITOR" | "DELIVERY" | "CONTRACTOR";

const VISIT_TYPE_LABEL: Record<VisitType, string> = {
  VISITOR: "Visitor",
  DELIVERY: "Delivery",
  CONTRACTOR: "Contractor",
};

const VISIT_TYPE_COLOR: Record<VisitType, string> = {
  VISITOR: "bg-emerald-50 text-emerald-700 border-emerald-100",
  DELIVERY: "bg-amber-50 text-amber-700 border-amber-100",
  CONTRACTOR: "bg-emerald-50 text-emerald-700 border-emerald-100",
};

export function VisitorGateLog({ onBack, ...restProps }: { onBack?: () => void; onNavigate?: (tab: TabId) => void } = {}) {
  void restProps;
  const [sites, setSites] = useState<{ id: string; name: string; clientName: string }[]>([]);
  const [visitorLogs, setVisitorLogs] = useState<VisitorLog[]>([]);
  const [activeLogs, setActiveLogs] = useState<VisitorLog[]>([]);

  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [idNumberOrPlate, setIdNumberOrPlate] = useState("");
  const [visitType, setVisitType] = useState<VisitType>("VISITOR");
  const [hostUnitOrDept, setHostUnitOrDept] = useState("");
  const [hostPhoneRaw, setHostPhoneRaw] = useState("");
  const [approvedByHost, setApprovedByHost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overstayAlertIds, setOverstayAlertIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [sList, logs] = await Promise.all([listSites(), listVisitorLogs()]);
      setSites(
        sList.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, clientName: s.clientName }))
      );
      setVisitorLogs(logs);
      setActiveLogs(logs.filter((v) => !v.timeOutUtc));
      recomputeOverstays(logs.filter((v) => !v.timeOutUtc));
    } catch {
      setError("Failed to load visitor gate log.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const recomputeOverstays = (active: VisitorLog[]) => {
    const flagged = new Set<string>();
    for (const v of active) {
      if (isVisitorOverstayed(v)) flagged.add(v.id);
    }
    setOverstayAlertIds(flagged);
  };

  // Poll active visitors every 60s to surface overstay alerts automatically.
  useEffect(() => {
    const timer = setInterval(() => {
      recomputeOverstays(activeLogs);
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [activeLogs]);

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSiteId || !visitorName.trim() || !idNumberOrPlate.trim() || !hostUnitOrDept.trim()) {
      setError("Please fill in all required fields (Visitor Name, ID/Plate, Host Unit/Dept).");
      return;
    }
    const masked = maskHostPhone(hostPhoneRaw.trim());
    if (!masked) {
      setError("Please enter a valid host phone number.");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await createVisitorLog({
        siteId: selectedSiteId,
        visitorName: visitorName.trim(),
        idNumberOrPlate: idNumberOrPlate.trim(),
        visitType,
        hostUnitOrDept: hostUnitOrDept.trim(),
        hostPhoneMasked: masked,
        timeInUtc: new Date().toISOString(),
        approvedByHost,
      });
      setSuccess(true);
      setVisitorName("");
      setIdNumberOrPlate("");
      setHostUnitOrDept("");
      setHostPhoneRaw("");
      setApprovedByHost(false);
      const [logs] = await Promise.all([listVisitorLogs(), listActiveVisitorLogs(selectedSiteId)]);
      setVisitorLogs(logs);
      setActiveLogs(logs.filter((v) => !v.timeOutUtc));
      recomputeOverstays(logs.filter((v) => !v.timeOutUtc));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to check in visitor.");
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async (visitor: VisitorLog) => {
    try {
      await signOutVisitor(visitor.id);
      const logs = await listVisitorLogs();
      setVisitorLogs(logs);
      setActiveLogs(logs.filter((v) => !v.timeOutUtc));
      setOverstayAlertIds(new Set());
      recomputeOverstays(logs.filter((v) => !v.timeOutUtc));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to sign out visitor.");
    }
  };

  const handleDismissAlert = (id: string) => {
    setOverstayAlertIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };


  const now = new Date();
  const overstayCount = activeLogs.filter((v) => overstayAlertIds.has(v.id)).length;
  const today = formatKampalaDate(now);
  const todayVisitors = visitorLogs.filter((v) => formatKampalaDate(new Date(v.timeInUtc)) === today);
  const signedOutToday = todayVisitors.filter((v) => Boolean(v.timeOutUtc)).length;

  const dailySummary = {
    totalCheckedIn: todayVisitors.length,
    active: activeLogs.length,
    signedOut: signedOutToday,
    overstay: overstayCount,
    byType: {
      VISITOR: todayVisitors.filter((v) => v.visitType === "VISITOR").length,
      DELIVERY: todayVisitors.filter((v) => v.visitType === "DELIVERY").length,
      CONTRACTOR: todayVisitors.filter((v) => v.visitType === "CONTRACTOR").length,
    },
  };

  if (loading) {
    return (
      <div className="p-6 text-sm text-slate-500">Loading Visitor Gate Log…</div>
    );
  }

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Visitor & Delivery Gate Log"
        description="Resident-safe check-in: host phone masked, overstay alert after 4 hours, 1-tap sign out."
      />

      {/* Check-in form */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-5">
        <div className="flex justify-between items-start gap-2">
          <h3 className="text-base font-bold text-navy-950">Fast Check-In</h3>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="text-xs font-medium text-slate-500 hover:text-navy-950 underline"
            >
              ← Back
            </button>
          )}
        </div>

        {error && <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 text-sm font-medium">{error}</div>}
        {success && (
          <div className="p-3 rounded-2xl bg-emerald-50 text-emerald-700 text-sm font-medium">
            Visitor checked in successfully (host phone masked).
          </div>
        )}

        <form onSubmit={handleCheckIn} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Target Site</label>
              <select
                aria-label="Target Site"
                value={selectedSiteId}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="">Select Site…</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.clientName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Visit Type</label>
              <select
                aria-label="Visit Type"
                value={visitType}
                onChange={(e) => setVisitType(e.target.value as VisitType)}
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {Object.entries(VISIT_TYPE_LABEL).map(([key, label]) => (
                  <option key={key} value={key as VisitType}>{label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="visitor-name" className="block text-xs font-semibold text-slate-700 mb-1">Visitor / Driver Name</label>
              <input
                id="visitor-name"
                aria-label="Visitor / Driver Name"
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="e.g. John Ssebagala"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>
            <div>
              <label htmlFor="visitor-id-plate" className="block text-xs font-semibold text-slate-700 mb-1">ID Number / Plate</label>
              <input
                id="visitor-id-plate"
                aria-label="ID Number / Plate"
                type="text"
                value={idNumberOrPlate}
                onChange={(e) => setIdNumberOrPlate(e.target.value)}
                placeholder="e.g. UBA 123A / ID 9876"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="visitor-host-unit" className="block text-xs font-semibold text-slate-700 mb-1">Host Unit / Dept</label>
              <input
                id="visitor-host-unit"
                aria-label="Host Unit / Dept"
                type="text"
                value={hostUnitOrDept}
                onChange={(e) => setHostUnitOrDept(e.target.value)}
                placeholder="e.g. Block B, Flat 14 / Reception"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>
            <div>
              <label htmlFor="visitor-host-phone" className="block text-xs font-semibold text-slate-700 mb-1">Host Phone (resident)</label>
              <p className="text-xs text-slate-600 mb-1">Stored masked only — raw number never shown to guards.</p>
              <input
                id="visitor-host-phone"
                aria-label="Host Phone (resident)"
                type="tel"
                value={hostPhoneRaw}
                onChange={(e) => setHostPhoneRaw(e.target.value)}
                placeholder="+256 772 123456"
                className="w-full min-h-[48px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="approvedByHost"
              checked={approvedByHost}
              onChange={(e) => setApprovedByHost(e.target.checked)}
              className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-600 mt-0.5"
            />
            <label htmlFor="approvedByHost" className="text-sm text-slate-700 leading-snug">
              Approved by host (resident confirmed the visit)
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-xl bg-navy-950 text-white px-5 py-3 text-sm font-semibold hover:bg-navy-800 transition shadow-sm disabled:opacity-50"
          >
            {saving ? "Checking In…" : "Check In Visitor / Delivery"}
          </button>
        </form>
      </div>

      {/* Active visitors list */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h3 className="text-base font-bold text-navy-950">Active Visitors On Site</h3>
            <p className="text-xs text-slate-500">{activeLogs.length} active · {overstayCount} overstaying &gt; 4h</p>
          </div>
        </div>

        {activeLogs.length === 0 ? (
          <EmptyState title="No active visitors" description="All visitors have signed out today. Use Fast Check-In above to log a new arrival." />
        ) : (
          <div className="grid gap-3">
            {activeLogs.map((v) => {
              const site = sites.find((s) => s.id === v.siteId);
              const overstayed = overstayAlertIds.has(v.id);
              const minutesOnSite = Math.floor(
                (new Date().getTime() - new Date(v.timeInUtc).getTime()) / (1000 * 60)
              );
              return (
                <div
                  key={v.id}
                  className={`bg-white border rounded-2xl p-4 shadow-sm flex justify-between items-start gap-3 ${
                    overstayed ? "border-2 border-red-200 bg-red-50" : "border-slate-100"
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${VISIT_TYPE_COLOR[v.visitType]}`}>
                        {VISIT_TYPE_LABEL[v.visitType]}
                      </span>
                      {overstayed && (
                        <span className="text-[10px] font-bold text-red-700 flex items-center gap-1">
                          ⏱️ OVERSTAY &gt; 4H
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-navy-950 truncate">{v.visitorName} {site ? `(${site.name})` : ""}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {v.idNumberOrPlate} · {v.hostUnitOrDept}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      Checked in {minutesOnSite}m ago · Host: {v.hostPhoneMasked}
                    </div>
                    {!v.approvedByHost && (
                      <div className="text-[10px] text-amber-700 mt-1 font-medium">⚠️ Not yet approved by host</div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleSignOut(v)}
                      className="min-h-[48px] rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-semibold hover:bg-emerald-700 transition shadow-sm"
                      title="Sign out visitor"
                    >
                      Sign Out
                    </button>
                    {overstayed && (
                      <button
                        onClick={() => handleDismissAlert(v.id)}
                        className="min-h-[48px] rounded-xl bg-slate-200 text-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-300 transition"
                        title="Dismiss alert"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Daily summary card */}
      <div className="bg-slate-50 p-5 rounded-3xl border border-slate-100">
        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Daily Gate Summary — {today}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="p-3 rounded-2xl bg-white border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Checked In</div>
            <div className="text-xl font-bold text-navy-950">{dailySummary.totalCheckedIn}</div>
          </div>
          <div className="p-3 rounded-2xl bg-white border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Active</div>
            <div className="text-xl font-bold text-navy-950">{dailySummary.active}</div>
          </div>
          <div className="p-3 rounded-2xl bg-white border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Signed Out</div>
            <div className="text-xl font-bold text-emerald-600">{dailySummary.signedOut}</div>
          </div>
          <div className={`p-3 rounded-2xl bg-white border border-slate-200 ${overstayCount > 0 ? "border-red-200" : ""}`}>
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Overstay &gt; 4h</div>
            <div className={`text-xl font-bold ${overstayCount > 0 ? "text-red-700" : "text-emerald-600"}`}>
              {dailySummary.overstay}
            </div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Visitors</div>
            <div className="text-xl font-bold text-navy-950">{dailySummary.byType.VISITOR}</div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Deliveries</div>
            <div className="text-xl font-bold text-amber-700">{dailySummary.byType.DELIVERY}</div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200">
            <div className="text-[10px] font-semibold text-slate-500 uppercase">Contractors</div>
            <div className="text-xl font-bold text-emerald-700">{dailySummary.byType.CONTRACTOR}</div>
          </div>
        </div>
        <p className="mt-3 text-[10px] text-slate-500">
          Host phone numbers are masked (e.g. 077****282) and excluded from client reports. Resident privacy by design.
        </p>
      </div>
    </div>
  );
}
