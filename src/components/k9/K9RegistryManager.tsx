/**
 * K9 Dog Registry, Vet Clearance Gate & Handler Pair Logs (V4.6.0).
 * Reads/writes Dexie IndexedDB and syncs bidirectionally via syncAll().
 * Zero hardcoded sample dogs.
 */

import { useCallback, useEffect, useState } from "react";
import { ScreenHeader } from "../ScreenHeader";
import { getDatabase } from "../../storage/db";
import { listGuards } from "../../storage/repositories/guards";
import { listSites } from "../../storage/repositories/sites";
import { syncAll } from "../../storage/cloudSync";
import { getAuthContext } from "../../lib/auth";
import { createId, nowIso } from "../../lib/id";
import { K9_VET_STATUS_OPTIONS, checkK9DeploymentEligibility } from "../../lib/k9";
import { formatKampalaDate } from "../../lib/time";
import type { Guard, K9Unit, K9VetClearanceStatus, Site } from "../../types/domain";

function formatSyncLabel(syncedAtUtc?: string): string {
  if (!syncedAtUtc) return "Saved on phone";
  const hhmm = new Date(syncedAtUtc).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `Sent · ${hhmm}`;
}

function vetBadgeClass(status: K9VetClearanceStatus): string {
  switch (status) {
    case "CLEARED":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "DUE_SOON":
      return "bg-amber-100 text-amber-900 border-amber-200";
    case "EXPIRED":
      return "bg-rose-100 text-rose-800 border-rose-200";
    case "MEDICAL_HOLD":
      return "bg-rose-200 text-rose-900 border-rose-300";
  }
}

export function K9RegistryManager({ onBack }: { onBack?: () => void }) {
  const [dogs, setDogs] = useState<K9Unit[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dogCode, setDogCode] = useState("");
  const [dogName, setDogName] = useState("");
  const [breed, setBreed] = useState("");
  const [rabiesExpiryDate, setRabiesExpiryDate] = useState("");
  const [vetClearanceStatus, setVetClearanceStatus] = useState<K9VetClearanceStatus>("CLEARED");
  const [assignedHandlerId, setAssignedHandlerId] = useState("");
  const [assignedSiteId, setAssignedSiteId] = useState("");
  const [kennelNotes, setKennelNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  // Optional inline feeding note per dog
  const [feedNotes, setFeedNotes] = useState<Record<string, string>>({});

  const todayStr = formatKampalaDate();

  const loadData = useCallback(async () => {
    try {
      const db = await getDatabase();
      const [allDogs, allGuards, allSites] = await Promise.all([
        db.k9Units.toArray(),
        listGuards(),
        listSites(),
      ]);
      allDogs.sort((a, b) => a.dogCode.localeCompare(b.dogCode));
      setDogs(allDogs);
      setGuards(allGuards.filter((g) => g.active && g.role === "GUARD"));
      setSites(allSites.filter((s) => s.active));
    } catch (e: any) {
      setError(e?.message ?? "Failed to load K9 registry.");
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
      // Non-fatal offline: IndexedDB write is already saved.
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setDogCode("");
    setDogName("");
    setBreed("");
    setRabiesExpiryDate("");
    setVetClearanceStatus("CLEARED");
    setAssignedHandlerId("");
    setAssignedSiteId("");
    setKennelNotes("");
    setIsActive(true);
  };

  const startEdit = (dog: K9Unit) => {
    setEditingId(dog.id);
    setDogCode(dog.dogCode);
    setDogName(dog.dogName);
    setBreed(dog.breed);
    setRabiesExpiryDate(dog.rabiesExpiryDate);
    setVetClearanceStatus(dog.vetClearanceStatus);
    setAssignedHandlerId(dog.assignedHandlerId ?? "");
    setAssignedSiteId(dog.assignedSiteId ?? "");
    setKennelNotes(dog.kennelNotes ?? "");
    setIsActive(dog.isActive);
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!dogCode.trim() || !dogName.trim() || !breed.trim() || !rabiesExpiryDate) {
      setError("Dog code, name, breed, and rabies expiry date are required.");
      return;
    }

    const auth = getAuthContext();
    const companyId = auth?.membership?.companyId || "local";
    const now = nowIso();
    const existing = editingId ? dogs.find((d) => d.id === editingId) : undefined;

    const record: K9Unit = {
      id: editingId ?? createId(),
      companyId: existing?.companyId || companyId,
      regionId: existing?.regionId ?? auth?.membership?.regionId ?? undefined,
      zoneId: existing?.zoneId ?? auth?.membership?.zoneId ?? undefined,
      dogCode: dogCode.trim().toUpperCase(),
      dogName: dogName.trim(),
      breed: breed.trim(),
      assignedHandlerId: assignedHandlerId || undefined,
      assignedSiteId: assignedSiteId || undefined,
      rabiesExpiryDate,
      vetClearanceStatus,
      lastFedAtUtc: existing?.lastFedAtUtc,
      kennelNotes: kennelNotes.trim() || undefined,
      isActive,
      updatedAtUtc: now,
      syncedAtUtc: undefined,
    };

    setSaving(true);
    try {
      const db = await getDatabase();
      await db.k9Units.put(record);
      await loadData();
      setShowForm(false);
      resetForm();
      setNotice(editingId ? "K9 unit updated on phone." : "K9 unit registered on phone.");
      void trySync();
    } catch (err: any) {
      setError(err?.message ?? "Failed to save K9 unit.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogFeeding = async (dog: K9Unit) => {
    setError(null);
    const now = nowIso();
    const extraNote = (feedNotes[dog.id] ?? "").trim();
    const updated: K9Unit = {
      ...dog,
      lastFedAtUtc: now,
      kennelNotes: extraNote || dog.kennelNotes,
      updatedAtUtc: now,
      syncedAtUtc: undefined,
    };
    const db = await getDatabase();
    await db.k9Units.put(updated);
    setDogs((prev) => prev.map((d) => (d.id === dog.id ? updated : d)));
    setFeedNotes((prev) => ({ ...prev, [dog.id]: "" }));
    setNotice(`Kennel feeding & health check logged for ${dog.dogName}.`);
    void trySync();
  };

  const guardName = (id?: string) => {
    if (!id) return "Unassigned";
    const g = guards.find((x) => x.id === id);
    return g ? `${g.name} (${g.badgeForceId})` : "Assigned guard";
  };

  const siteName = (id?: string) => {
    if (!id) return "Unassigned";
    const s = sites.find((x) => x.id === id);
    return s ? s.name : "Assigned site";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHeader
          title="K9 Dog Registry & Vet Clearance"
          description="Track police-vetted K9 units, rabies vaccination gates, handler pairs, and daily kennel feeding logs."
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
              if (showForm) {
                setShowForm(false);
                resetForm();
              } else {
                resetForm();
                setShowForm(true);
              }
            }}
            className="rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-navy-800"
          >
            {showForm ? "Cancel" : "+ Register K9 Unit"}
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

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
        >
          <h3 className="text-sm font-bold text-navy-950">
            {editingId ? "Edit K9 Unit" : "Register New K9 Unit"}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Dog Code
              </label>
              <input
                type="text"
                value={dogCode}
                onChange={(e) => setDogCode(e.target.value)}
                placeholder="e.g., K9-01"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Dog Name
              </label>
              <input
                type="text"
                value={dogName}
                onChange={(e) => setDogName(e.target.value)}
                placeholder="Registered name"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Breed
              </label>
              <input
                type="text"
                value={breed}
                onChange={(e) => setBreed(e.target.value)}
                placeholder="e.g., German Shepherd"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Rabies Expiry Date
              </label>
              <input
                type="date"
                value={rabiesExpiryDate}
                onChange={(e) => setRabiesExpiryDate(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Vet Clearance Status
              </label>
              <select
                value={vetClearanceStatus}
                onChange={(e) => setVetClearanceStatus(e.target.value as K9VetClearanceStatus)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {K9_VET_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Assigned Handler (Guard)
              </label>
              <select
                value={assignedHandlerId}
                onChange={(e) => setAssignedHandlerId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">— Unassigned —</option>
                {guards.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.badgeForceId}){g.specialization === "K9_HANDLER" ? " · K9 Handler" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Assigned Site
              </label>
              <select
                value={assignedSiteId}
                onChange={(e) => setAssignedSiteId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                <option value="">— Unassigned —</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 pt-5">
              <input
                id="k9-active-toggle"
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <label htmlFor="k9-active-toggle" className="text-xs font-semibold text-slate-700">
                Unit Active in Roster
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Kennel Notes
              </label>
              <textarea
                rows={2}
                value={kennelNotes}
                onChange={(e) => setKennelNotes(e.target.value)}
                placeholder="Feeding schedule, temperament, medical notes..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving ? "Saving..." : editingId ? "Save Changes" : "Register Unit"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Loading K9 registry...</p>
      ) : dogs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No K9 units registered yet. Tap &ldquo;+ Register K9 Unit&rdquo; to add one.
        </div>
      ) : (
        <div className="space-y-3">
          {dogs.map((dog) => {
            const eligibility = checkK9DeploymentEligibility(dog, todayStr);
            return (
              <div
                key={dog.id}
                className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-navy-950">
                      {dog.dogCode} · {dog.dogName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {dog.breed} · Rabies expires: <span className="font-semibold text-slate-700">{dog.rabiesExpiryDate}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${vetBadgeClass(
                        dog.vetClearanceStatus,
                      )}`}
                    >
                      {dog.vetClearanceStatus.replace("_", " ")}
                    </span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {formatSyncLabel(dog.syncedAtUtc)}
                    </span>
                  </div>
                </div>

                {!eligibility.eligible && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
                    {eligibility.reason}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <p className="text-[10px] font-bold uppercase text-slate-600">Handler</p>
                    <p className="font-semibold text-navy-950">{guardName(dog.assignedHandlerId)}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <p className="text-[10px] font-bold uppercase text-slate-600">Assigned Site</p>
                    <p className="font-semibold text-navy-950">{siteName(dog.assignedSiteId)}</p>
                  </div>
                </div>

                <div className="text-xs text-slate-600">
                  <span className="font-semibold">Last fed &amp; health check:</span>{" "}
                  {dog.lastFedAtUtc ? new Date(dog.lastFedAtUtc).toLocaleString() : "Not logged yet"}
                </div>

                {dog.kennelNotes && (
                  <p className="text-xs text-slate-700 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                    {dog.kennelNotes}
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  {dog.isActive && (
                    <>
                      <input
                        type="text"
                        value={feedNotes[dog.id] ?? ""}
                        onChange={(e) =>
                          setFeedNotes((prev) => ({ ...prev, [dog.id]: e.target.value }))
                        }
                        placeholder="Optional kennel note..."
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLogFeeding(dog)}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Log Kennel Feeding &amp; Health Check
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => startEdit(dog)}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
