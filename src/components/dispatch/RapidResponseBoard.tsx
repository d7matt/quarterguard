/**
 * Rapid Response & Alarm Dispatch SLA Tracker (V4.6.0).
 * Reads/writes Dexie IndexedDB and triggers bidirectional sync via syncAll().
 * Zero hardcoded sample vehicles, callsigns, or dispatches.
 */

import { useCallback, useEffect, useState } from "react";
import { ScreenHeader } from "../ScreenHeader";
import { getDatabase } from "../../storage/db";
import { listSites } from "../../storage/dataService";
import { createObEntry } from "../../storage/repositories/occurrenceBook";
import { syncAll } from "../../storage/cloudSync";
import { getAuthContext } from "../../lib/auth";
import { createId, nowIso } from "../../lib/id";
import {
  DEFAULT_TARGET_SLA_MINUTES,
  TRIGGER_SOURCE_OPTIONS,
  computeResponseSla,
  formatSlaBadgeLabel,
  formatTriggerSource,
} from "../../lib/rapidResponse";
import type {
  RapidResponseDispatch,
  RapidResponseTriggerSource,
  Site,
} from "../../types/domain";

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDateTimeInput(val: string): string {
  if (!val) return nowIso();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? nowIso() : d.toISOString();
}

function formatSyncLabel(syncedAtUtc?: string): string {
  if (!syncedAtUtc) return "Saved on phone";
  const hhmm = new Date(syncedAtUtc).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Sent · ${hhmm}`;
}

function formatTime(iso?: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RapidResponseBoard({ onBack }: { onBack?: () => void }) {
  const [dispatches, setDispatches] = useState<RapidResponseDispatch[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New Dispatch Form
  const [showForm, setShowForm] = useState(false);
  const [siteId, setSiteId] = useState("");
  const [customLocation, setCustomLocation] = useState("");
  const [triggerSource, setTriggerSource] = useState<RapidResponseTriggerSource>("ALARM_SIGNAL");
  const [vehicleCallsign, setVehicleCallsign] = useState("");
  const [crewLeaderName, setCrewLeaderName] = useState("");
  const [alarmReceivedLocal, setAlarmReceivedLocal] = useState(() => toLocalDateTimeInput(nowIso()));
  const [targetSlaMinutes, setTargetSlaMinutes] = useState(DEFAULT_TARGET_SLA_MINUTES);

  // Resolve Modal
  const [resolving, setResolving] = useState<RapidResponseDispatch | null>(null);
  const [sceneOutcome, setSceneOutcome] = useState("");
  const [isFalseAlarm, setIsFalseAlarm] = useState(false);
  const [publishToClient, setPublishToClient] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const db = await getDatabase();
      const [allDispatches, allSites] = await Promise.all([
        db.rapidResponseDispatches.toArray(),
        listSites(),
      ]);
      allDispatches.sort((a, b) => b.alarmReceivedUtc.localeCompare(a.alarmReceivedUtc));
      setDispatches(allDispatches);
      setSites(allSites.filter((s) => s.active));
    } catch (e: any) {
      setError(e?.message ?? "Failed to load rapid response dispatches.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const trySync = async () => {
    try {
      await syncAll();
      await loadData();
    } catch {
      // Non-fatal offline: local IndexedDB write is already saved.
    }
  };

  const handleCreateDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const selectedSite = sites.find((s) => s.id === siteId);
    const resolvedSiteName = selectedSite?.name || customLocation.trim();

    if (!resolvedSiteName) {
      setError("Select a site or enter a location.");
      return;
    }
    if (!vehicleCallsign.trim()) {
      setError("Enter a response vehicle callsign.");
      return;
    }
    if (!crewLeaderName.trim()) {
      setError("Enter the crew leader name.");
      return;
    }

    const slaTarget = Math.max(1, Math.round(Number(targetSlaMinutes) || DEFAULT_TARGET_SLA_MINUTES));
    const auth = getAuthContext();
    const companyId = auth?.membership?.companyId || "local";
    const now = nowIso();

    const record: RapidResponseDispatch = {
      id: createId(),
      companyId,
      regionId: selectedSite?.regionId ?? auth?.membership?.regionId ?? undefined,
      zoneId: selectedSite?.zoneId ?? auth?.membership?.zoneId ?? undefined,
      siteId: selectedSite?.id,
      siteName: resolvedSiteName,
      clientId: selectedSite?.clientId || undefined,
      triggerSource,
      vehicleCallsign: vehicleCallsign.trim(),
      crewLeaderName: crewLeaderName.trim(),
      alarmReceivedUtc: fromLocalDateTimeInput(alarmReceivedLocal),
      targetSlaMinutes: slaTarget,
      status: "ALARM_RECEIVED",
      publishedToClient: false,
      updatedAtUtc: now,
    };

    setSaving(true);
    try {
      const db = await getDatabase();
      await db.rapidResponseDispatches.put(record);
      setDispatches((prev) => [record, ...prev]);
      setShowForm(false);
      setSiteId("");
      setCustomLocation("");
      setVehicleCallsign("");
      setCrewLeaderName("");
      setAlarmReceivedLocal(toLocalDateTimeInput(nowIso()));
      setTargetSlaMinutes(DEFAULT_TARGET_SLA_MINUTES);
      setNotice("Dispatch logged on phone.");
      void trySync();
    } catch (err: any) {
      setError(err?.message ?? "Failed to save dispatch.");
    } finally {
      setSaving(false);
    }
  };

  const handleMarkDispatched = async (dispatch: RapidResponseDispatch) => {
    setError(null);
    const now = nowIso();
    const updated: RapidResponseDispatch = {
      ...dispatch,
      dispatchedUtc: now,
      status: "DISPATCHED",
      updatedAtUtc: now,
      syncedAtUtc: undefined,
    };
    const db = await getDatabase();
    await db.rapidResponseDispatches.put(updated);
    setDispatches((prev) => prev.map((d) => (d.id === dispatch.id ? updated : d)));
    setNotice(`${dispatch.vehicleCallsign} marked dispatched.`);
    void trySync();
  };

  const handleMarkArrived = async (dispatch: RapidResponseDispatch) => {
    setError(null);
    const now = nowIso();
    const sla = computeResponseSla(dispatch.alarmReceivedUtc, now, dispatch.targetSlaMinutes);
    const updated: RapidResponseDispatch = {
      ...dispatch,
      dispatchedUtc: dispatch.dispatchedUtc ?? now,
      arrivedOnSceneUtc: now,
      responseMinutes: sla.responseMinutes,
      slaMet: sla.slaMet,
      status: "ON_SCENE",
      updatedAtUtc: now,
      syncedAtUtc: undefined,
    };
    const db = await getDatabase();
    await db.rapidResponseDispatches.put(updated);
    setDispatches((prev) => prev.map((d) => (d.id === dispatch.id ? updated : d)));
    setNotice(
      sla.slaMet
        ? `${dispatch.vehicleCallsign} arrived — SLA MET (${sla.responseMinutes}m / ${dispatch.targetSlaMinutes}m).`
        : `${dispatch.vehicleCallsign} arrived — SLA BREACH (${sla.responseMinutes}m / ${dispatch.targetSlaMinutes}m).`,
    );
    void trySync();
  };

  const handleConfirmResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolving) return;
    setError(null);
    setSaving(true);

    try {
      const now = nowIso();
      const arrivedUtc = resolving.arrivedOnSceneUtc ?? now;
      const sla = computeResponseSla(
        resolving.alarmReceivedUtc,
        arrivedUtc,
        resolving.targetSlaMinutes,
      );
      const outcomeText = sceneOutcome.trim() || (isFalseAlarm ? "False alarm confirmed on site." : "Scene cleared and secured.");
      const updated: RapidResponseDispatch = {
        ...resolving,
        dispatchedUtc: resolving.dispatchedUtc ?? arrivedUtc,
        arrivedOnSceneUtc: arrivedUtc,
        resolvedUtc: now,
        responseMinutes: sla.responseMinutes,
        slaMet: sla.slaMet,
        status: isFalseAlarm ? "FALSE_ALARM" : "RESOLVED",
        sceneOutcome: outcomeText,
        publishedToClient: publishToClient,
        updatedAtUtc: now,
        syncedAtUtc: undefined,
      };

      const db = await getDatabase();
      await db.rapidResponseDispatches.put(updated);

      // Automatically record resolved dispatch in Digital Occurrence Book.
      const auth = getAuthContext();
      const obSiteId = updated.siteId || sites[0]?.id;
      if (obSiteId) {
        const badge = formatSlaBadgeLabel(updated) ?? `${updated.responseMinutes}m`;
        try {
          await createObEntry({
            siteId: obSiteId,
            entryType: "RESCUE",
            recordedById: auth?.userId ?? "control-room",
            recordedByName: updated.crewLeaderName,
            summary: `[Rapid Response ${updated.vehicleCallsign}] ${formatTriggerSource(updated.triggerSource)} at ${updated.siteName} — ${updated.status} (${badge}). Outcome: ${outcomeText}`,
            occurredAtUtc: now,
          });
        } catch {
          // Non-fatal: dispatch resolution still succeeds.
        }
      }

      setDispatches((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setResolving(null);
      setSceneOutcome("");
      setIsFalseAlarm(false);
      setPublishToClient(true);
      setNotice("Dispatch resolved, logged in Occurrence Book.");
      void trySync();
    } catch (err: any) {
      setError(err?.message ?? "Failed to resolve dispatch.");
    } finally {
      setSaving(false);
    }
  };

  const activeDispatches = dispatches.filter(
    (d) => d.status === "ALARM_RECEIVED" || d.status === "DISPATCHED" || d.status === "ON_SCENE",
  );
  const completedDispatches = dispatches.filter(
    (d) => d.status === "RESOLVED" || d.status === "FALSE_ALARM",
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHeader
          title="Rapid Response & Alarm Dispatch"
          description="Live SLA tracking for alarm signals, SOS alerts, and emergency vehicle dispatches."
        />
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAlarmReceivedLocal(toLocalDateTimeInput(nowIso()));
              setShowForm((prev) => !prev);
            }}
            className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700"
          >
            {showForm ? "Cancel" : "+ New Alarm / SOS Dispatch"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* New Alarm / SOS Dispatch Form */}
      {showForm && (
        <form
          onSubmit={handleCreateDispatch}
          className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
        >
          <h3 className="text-sm font-bold text-navy-950">Log New Alarm / SOS Dispatch</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Registered Site
              </label>
              <select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">— Or enter custom location below —</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Custom Location (if not in list)
              </label>
              <input
                type="text"
                value={customLocation}
                onChange={(e) => setCustomLocation(e.target.value)}
                disabled={Boolean(siteId)}
                placeholder="e.g., Kololo Plot 14 Gate B"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Trigger Source
              </label>
              <select
                value={triggerSource}
                onChange={(e) => setTriggerSource(e.target.value as RapidResponseTriggerSource)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {TRIGGER_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Vehicle Callsign
              </label>
              <input
                type="text"
                value={vehicleCallsign}
                onChange={(e) => setVehicleCallsign(e.target.value)}
                placeholder="e.g., RRV-01"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Crew Leader Name
              </label>
              <input
                type="text"
                value={crewLeaderName}
                onChange={(e) => setCrewLeaderName(e.target.value)}
                placeholder="Full name"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Alarm Received Time
              </label>
              <input
                type="datetime-local"
                value={alarmReceivedLocal}
                onChange={(e) => setAlarmReceivedLocal(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Target SLA (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={180}
                value={targetSlaMinutes}
                onChange={(e) => setTargetSlaMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Create Dispatch"}
            </button>
          </div>
        </form>
      )}

      {/* Active Dispatches */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-navy-950">
            Active Dispatches ({activeDispatches.length})
          </h3>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500">Loading dispatches...</p>
        ) : activeDispatches.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            No active alarm dispatches. Tap &ldquo;+ New Alarm / SOS Dispatch&rdquo; to log one.
          </div>
        ) : (
          <div className="space-y-3">
            {activeDispatches.map((d) => {
              const slaBadge = formatSlaBadgeLabel(d);
              return (
                <div
                  key={d.id}
                  className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-navy-950">{d.siteName}</p>
                      <p className="text-xs text-slate-500">
                        {formatTriggerSource(d.triggerSource)} · {d.vehicleCallsign} · Crew Leader: {d.crewLeaderName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                        {d.status.replace("_", " ")}
                      </span>
                      {slaBadge && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            d.slaMet
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {slaBadge}
                        </span>
                      )}
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        {formatSyncLabel(d.syncedAtUtc)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                      <p className="text-[10px] font-bold uppercase text-slate-600">Alarm</p>
                      <p className="font-semibold text-navy-950">{formatTime(d.alarmReceivedUtc)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                      <p className="text-[10px] font-bold uppercase text-slate-600">Dispatched</p>
                      <p className="font-semibold text-navy-950">{formatTime(d.dispatchedUtc)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                      <p className="text-[10px] font-bold uppercase text-slate-600">Arrived</p>
                      <p className="font-semibold text-navy-950">{formatTime(d.arrivedOnSceneUtc)}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {d.status === "ALARM_RECEIVED" && (
                      <button
                        type="button"
                        onClick={() => void handleMarkDispatched(d)}
                        className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700"
                      >
                        Mark Vehicle Dispatched
                      </button>
                    )}
                    {(d.status === "ALARM_RECEIVED" || d.status === "DISPATCHED") && (
                      <button
                        type="button"
                        onClick={() => void handleMarkArrived(d)}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Mark Arrived on Scene
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setResolving(d);
                        setSceneOutcome(d.sceneOutcome ?? "");
                        setIsFalseAlarm(false);
                        setPublishToClient(Boolean(d.clientId));
                      }}
                      className="rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-navy-800"
                    >
                      Resolve &amp; Close
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Resolved History */}
      {completedDispatches.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-navy-950">
            Resolved Dispatches ({completedDispatches.length})
          </h3>
          <div className="space-y-2.5">
            {completedDispatches.map((d) => {
              const slaBadge = formatSlaBadgeLabel(d);
              return (
                <div
                  key={d.id}
                  className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm space-y-1.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-navy-950">{d.siteName}</p>
                      <p className="text-xs text-slate-500">
                        {formatTriggerSource(d.triggerSource)} · {d.vehicleCallsign} · {d.crewLeaderName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {slaBadge && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            d.slaMet
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {slaBadge}
                        </span>
                      )}
                      {d.publishedToClient && (
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                          Published to Client
                        </span>
                      )}
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        {formatSyncLabel(d.syncedAtUtc)}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">
                    Alarm {formatTime(d.alarmReceivedUtc)} → Arrived {formatTime(d.arrivedOnSceneUtc)} → Resolved {formatTime(d.resolvedUtc)}
                  </p>
                  {d.sceneOutcome && (
                    <p className="text-xs text-slate-700 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                      {d.sceneOutcome}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Resolve & Close Modal */}
      {resolving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleConfirmResolve}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-navy-950">
              Resolve &amp; Close · {resolving.vehicleCallsign}
            </h3>
            <p className="text-xs text-slate-500">
              Closing this dispatch automatically logs a tamper-evident entry in the Digital Occurrence Book.
            </p>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Scene Outcome Notes
              </label>
              <textarea
                rows={3}
                value={sceneOutcome}
                onChange={(e) => setSceneOutcome(e.target.value)}
                placeholder="Describe what the crew found and action taken..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isFalseAlarm}
                onChange={(e) => setIsFalseAlarm(e.target.checked)}
              />
              Mark as False Alarm
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <input
                type="checkbox"
                checked={publishToClient}
                onChange={(e) => setPublishToClient(e.target.checked)}
              />
              Publish SLA Proof to Client Portal
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolving(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {saving ? "Closing..." : "Confirm & Close"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
