import { useCallback, useEffect, useMemo, useState } from "react";
import type { OccurrenceBookEntry, OccurrenceBookEntryType, Site } from "../../types/domain";
import { listSites } from "../../storage/repositories/sites";
import { createObEntry, listObEntries } from "../../storage/repositories/occurrenceBook";
import { verifyObChain, type ObChainVerification } from "../../lib/occurrenceBook";
import { getAuthContext } from "../../lib/auth";
import { syncAll } from "../../storage/cloudSync";
import { ScreenHeader } from "../ScreenHeader";

const ENTRY_TYPES: { value: OccurrenceBookEntryType; label: string }[] = [
  { value: "PATROL_NOTE", label: "Patrol Note" },
  { value: "CHECK_IN", label: "Verified Check-In" },
  { value: "HANDOVER", label: "Shift Handover" },
  { value: "INCIDENT", label: "Incident" },
  { value: "INSPECTION", label: "Inspection" },
  { value: "VISITOR_NOTE", label: "Visitor / Gate Note" },
  { value: "RESCUE", label: "Standby Rescue" },
];

type DigitalOccurrenceBookProps = {
  initialSiteId?: string | null;
};

export function DigitalOccurrenceBook({ initialSiteId }: DigitalOccurrenceBookProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [entries, setEntries] = useState<OccurrenceBookEntry[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(initialSiteId || "");
  const [verification, setVerification] = useState<ObChainVerification>({ intact: true, checkedCount: 0 });
  const [showForm, setShowForm] = useState(false);
  const [entryType, setEntryType] = useState<OccurrenceBookEntryType>("PATROL_NOTE");
  const [summary, setSummary] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const auth = getAuthContext();

  const loadData = useCallback(async (siteIdFilter: string) => {
    setLoading(true);
    try {
      const [allSites, obRows] = await Promise.all([
        listSites(),
        listObEntries(siteIdFilter || undefined),
      ]);
      setSites(allSites);

      const effectiveSiteId = siteIdFilter || allSites[0]?.id || "";
      if (!siteIdFilter && effectiveSiteId) {
        setSelectedSiteId(effectiveSiteId);
        const siteRows = await listObEntries(effectiveSiteId);
        setEntries(siteRows);
        setVerification(await verifyObChain(siteRows));
      } else {
        setEntries(obRows);
        setVerification(await verifyObChain(obRows));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedSiteId);
  }, [loadData, selectedSiteId]);

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId),
    [sites, selectedSiteId],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSiteId) {
      setError("Please select a site first.");
      return;
    }
    if (!summary.trim()) {
      setError("Please enter an occurrence summary.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createObEntry({
        siteId: selectedSiteId,
        entryType,
        recordedById: auth?.userId ?? "local-user",
        recordedByName: auth?.email ?? auth?.membership?.role ?? "Duty Supervisor",
        summary: summary.trim(),
      });
      setSummary("");
      setShowForm(false);
      await loadData(selectedSiteId);
      void syncAll().catch(() => {});
    } catch (err: any) {
      setError(err?.message ?? "Failed to record OB entry.");
    } finally {
      setSaving(false);
    }
  }

  // Display newest first for fast duty reading while preserving hash order verification.
  const displayEntries = useMemo(() => [...entries].reverse(), [entries]);

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Digital Occurrence Book (OB)"
        description="Tamper-evident SHA-256 hash-chained site logbook synced across devices."
      />

      {/* Site filter + Chain verification badge + Add button */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
          <div className="flex-1 min-w-0">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Site Logbook
            </label>
            <select
              aria-label="Site Logbook"
              value={selectedSiteId}
              onChange={(e) => setSelectedSiteId(e.target.value)}
              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-navy-950"
            >
              {sites.length === 0 && <option value="">No sites available</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.areaZone}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            disabled={!selectedSiteId}
            className="sm:mt-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-50 min-h-[44px] shrink-0"
          >
            {showForm ? "Cancel" : "+ New OB Entry"}
          </button>
        </div>

        {/* SHA-256 hash-chain status badge */}
        <div
          className={`flex items-center justify-between rounded-xl px-3 py-2 border text-xs font-semibold ${
            verification.intact
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <span>
            {verification.intact
              ? "Chain Intact ✓"
              : `⚠ Chain Tamper Alert: ${verification.reason || "Hash mismatch"}`}
          </span>
          <span className="font-mono text-[11px] opacity-80">
            {verification.checkedCount} entr{verification.checkedCount === 1 ? "y" : "ies"}
          </span>
        </div>
      </div>

      {/* Fast + New OB Entry Form */}
      {showForm && (
        <form onSubmit={handleSubmit} className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
          <p className="text-sm font-bold text-navy-950">
            New Entry — {selectedSite?.name || "Selected Site"}
          </p>
          {error && <p className="text-xs font-semibold text-red-700">{error}</p>}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Entry Type</label>
            <select
              aria-label="Entry Type"
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as OccurrenceBookEntryType)}
              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {ENTRY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Occurrence Summary *</label>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              required
              placeholder="Record key events, visitor escort, seal check, or handover notes..."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-navy-950 hover:bg-navy-900 text-white py-2.5 text-sm font-bold disabled:opacity-50 min-h-[44px]"
          >
            {saving ? "Hashing & Saving…" : "Save Tamper-Evident OB Entry"}
          </button>
        </form>
      )}

      {/* Chronological Feed */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            Verifying occurrence book chain…
          </div>
        ) : displayEntries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No OB entries for this site yet. Verified check-ins, incidents, and manual notes appear here automatically.
          </div>
        ) : (
          displayEntries.map((entry) => {
            const isBroken = verification.brokenEntryId === entry.id;
            return (
              <div
                key={entry.id}
                className={`rounded-2xl border p-4 bg-white shadow-sm space-y-2 ${
                  isBroken ? "border-red-400 bg-red-50/40" : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-navy-950 bg-slate-100 px-2 py-0.5 rounded">
                      {entry.obNumber}
                    </span>
                    <span className="rounded-full bg-emerald-50 text-emerald-900 px-2 py-0.5 text-[11px] font-semibold">
                      {entry.entryType.replace(/_/g, " ")}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {new Date(entry.occurredAtUtc).toLocaleString()}
                  </span>
                </div>

                <p className="text-sm text-slate-800">{entry.summary}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px] text-slate-500">
                  <span>Recorded by: <strong className="text-slate-700">{entry.recordedByName}</strong></span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">#{entry.entryHash.slice(0, 10)}</span>
                    <span className={entry.syncedAtUtc ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
                      {entry.syncedAtUtc ? "Synced" : "Pending"}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
