/**
 * Structured Incident Report Form Component
 * Upgraded with Category, Time & GPS lock, Photo capture, Action Taken,
 * Police/OB Reference, and a separate Client-Ready Summary field.
 */

import { useEffect, useState } from "react";
import type { IncidentCategory, Site, StructuredIncident, Region, Zone } from "../../types/domain";
import { listSites, getDatabase } from "../../storage/dataService";
import { createIncident } from "../../storage/repositories/incidents";
import {
  isCriticalException,
  getOpsManagerPhone,
  exceptionAlertText,
  sendWhatsAppAlert,
  resolveEscalationRouting,
} from "../../lib/whatsapp";

import { publishEvent } from "../../storage/repositories/publishedEvents";

interface IncidentReportFormProps {

  sites: Site[];
  onSaved?: () => void;
  onCancel?: () => void;
}

/** Quick preset tags per incident category — guards & supervisors log integrity events in 2 taps. */
const PRESET_TAGS: Record<IncidentCategory, string[]> = {
  INTRUSION: ["Forced Entry", "Broken Gate", "Unidentified Person"],
  THEFT_ATTEMPT: ["Stolen Goods", "Attempted Removal", "Caught in Act"],
  PROPERTY_DAMAGE: ["Broken Window", "Damaged Fence", "Vehicle Damage"],
  GUARD_MISCONDUCT: ["Sleeping on Post", "Unauthorized Absence", "Improper Uniform"],
  MEDICAL_EMERGENCY: ["Injury", "Illness", "Ambulance Called"],
  OTHER: ["Miscellaneous"],
  SUSPICIOUS_ACTIVITY: ["Unverified Night Delivery", "Perimeter Photography", "Denied Entry", "Loitering"],
  BRIBE_OR_GIFT_REFUSAL: ["Cash Offer Refused", "Gift Offer Refused", "Favour Request Denied"],
};

export function IncidentReportForm({ sites, onSaved, onCancel }: IncidentReportFormProps) {
  const [siteId, setSiteId] = useState(sites[0]?.id || "");
  const [category, setCategory] = useState<IncidentCategory>("INTRUSION");
  const [summary, setSummary] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [clientSafeSummary, setClientSafeSummary] = useState("");
  const [policeObRef, setPoliceObRef] = useState("");
  const [clientNotified, setClientNotified] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [lat, setLat] = useState<number | undefined>(undefined);
  const [lng, setLng] = useState<number | undefined>(undefined);
  const [gpsLabel, setGpsLabel] = useState<string>("GPS unavailable");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [showWhatsAppAlert, setShowWhatsAppAlert] = useState(false);
  const [opsManagerPhone, setOpsManagerPhoneLocal] = useState(getOpsManagerPhone());
  const [sendingAlert, setSendingAlert] = useState(false);
  const [published, setPublished] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [audioNoteDataUrl, setAudioNoteDataUrl] = useState<string | undefined>(undefined);
  const [audioRecording, setAudioRecording] = useState(false);
  const [audioSeconds, setAudioSeconds] = useState(0);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);
  const [exportPacket, setExportPacket] = useState(false);
  const [lastCreatedIncident, setLastCreatedIncident] = useState<StructuredIncident | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [copiedCc, setCopiedCc] = useState(false);

  useEffect(() => {
    (async () => {
      const db = await getDatabase();
      const [regs, zns] = await Promise.all([db.regions.toArray(), db.zones.toArray()]);
      setRegions(regs);
      setZones(zns);
    })();
  }, []);

  async function handleCaptureGps() {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLat(pos.coords.latitude);
          setLng(pos.coords.longitude);
          setGpsLabel(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
        },
        () => {
          setLat(undefined);
          setLng(undefined);
          setGpsLabel("GPS unavailable");
          setError("Failed to obtain current GPS location.");
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    } else {
      setGpsLabel("GPS unavailable");
    }
  }

  // Auto-select the category's quick preset tags when the category changes,
  // so guards & supervisors can log integrity events in 2 taps.
  useEffect(() => {
    setTags(PRESET_TAGS[category]?.slice() ?? []);
  }, [category]);

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoDataUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim() || !actionTaken.trim()) {
      setError("Please provide a summary and action taken.");
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const created = await createIncident({
        siteId,
        occurredAtUtc: new Date().toISOString(),
        lat: lat ?? 0,
        lng: lng ?? 0,
        category,
        summary,
        actionTaken,
        clientNotified,
        policeObRef: policeObRef.trim() || undefined,
        photoDataUrl,
        clientSafeSummary: clientSafeSummary.trim() || `Security incident resolved at site. Category: ${category}.`,
        audioNoteDataUrl,
      });
      setSuccess(true);
      setLastCreatedIncident(created);
      if (onSaved) onSaved();

      if (isCriticalException(category)) {
        setShowWhatsAppAlert(true);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save incident report.");
    } finally {
      setLoading(false);
    }
  }

  // ---- 30-second internal voice note recorder ----
  async function startAudioNote() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Audio recording not supported on this device.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      setMediaRecorder(recorder);
      setAudioRecording(true);
      setAudioSeconds(0);
      const timer = setInterval(() => setAudioSeconds((s) => s + 1), 1000);
      recorder.ondataavailable = (e) => {
        if (e.data.size && e.data.size > 0) {
          const url = URL.createObjectURL(e.data);
          setAudioNoteDataUrl(url);
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer);
        setMediaRecorder(null);
      };
      recorder.onerror = () => {
        recorder.stop();
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer);
        setMediaRecorder(null);
        setAudioRecording(false);
        setError("Audio recording failed — continuing without voice note.");
      };
      recorder.start(1000);
      // Hard stop at 30 seconds.
      setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
        setAudioRecording(false);
      }, 30 * 1000);
    } catch {
      setError("Microphone access denied — continuing without voice note.");
    }
  }

  function stopAudioNote() {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
    setAudioRecording(false);
    setMediaRecorder(null);
  }

  function clearAudioNote() {
    if (audioNoteDataUrl) URL.revokeObjectURL(audioNoteDataUrl);
    setAudioNoteDataUrl(undefined);
    setAudioRecording(false);
    if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
    setMediaRecorder(null);
  }

  // ---- Export Investigation Packet ----
  async function exportInvestigationPacket(incident: StructuredIncident) {
    const siteList = await listSites();
    const site = siteList.find((s) => s.id === incident.siteId);
    const lines: string[] = [];
    lines.push("QUARTERGUARD (ZAMU) — INVESTIGATION PACKET");
    lines.push("Chronological timeline for Police / insurer review");
    lines.push("Generated locally on-device. Internal voice notes are NOT included (internal only).");
    lines.push("");
    lines.push(`Incident ID: ${incident.incidentId}`);
    lines.push(`Site: ${site?.name ?? "Unknown Site"} (${site?.clientName ?? "—"})`);
    lines.push(`Category: ${incident.category}`);
    lines.push(`Occurred At (UTC): ${incident.occurredAtUtc}`);
    lines.push(`GPS: ${incident.lat.toFixed(6)}, ${incident.lng.toFixed(6)}`);
    lines.push(`Police / OB Ref: ${incident.policeObRef ?? "—"}`);
    lines.push("");
    lines.push("--- TIMELINE ---");
    lines.push(`1. [INCIDENT] ${new Date(incident.occurredAtUtc).toLocaleString()} UTC — ${incident.category}: ${incident.summary}`);
    if (incident.photoDataUrl) {
      lines.push(`2. [PHOTO EVIDENCE] Photo attached at incident time (${incident.photoDataUrl.length} bytes base64).`);
    }
    if (incident.audioNoteDataUrl) {
      lines.push(`3. [VOICE NOTE] 30-second internal voice note recorded (internal use only — excluded from client report).`);
    }
    lines.push(`4. [SUPERVISOR INSPECTION] Action taken: ${incident.actionTaken}`);
    lines.push(`5. [FOLLOW-UP] Client notified: ${incident.clientNotified ? "Yes" : "No"}`);
    lines.push("");
    lines.push(`Report generated: ${new Date().toISOString()} UTC`);
    lines.push("_Zamu (by QuarterGuard) — Internal investigation packet._");

    const text = lines.join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Investigation_Packet_${incident.incidentId}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportPacket(false);
  }

  const selectedSite = sites.find((s) => s.id === siteId);
  const routing = resolveEscalationRouting({
    site: selectedSite,
    zones,
    regions,
    fallbackPrimaryPhone: opsManagerPhone,
  });

  function buildExceptionPayload() {
    return exceptionAlertText({
      brandName: "Zamu",
      siteName: selectedSite?.name ?? "Unknown Site",
      clientName: selectedSite?.clientName,
      areaZone: selectedSite?.areaZone,
      category,
      occurredAtUtc: new Date().toISOString(),
      gps: { lat: lat as any, lng: lng as any },
      summary,
      ccLine: routing.ccLine,
    });
  }

  async function sendCriticalWhatsAppAlert(targetPhone?: string) {
    const recipient = (targetPhone ?? opsManagerPhone ?? routing.primaryPhone).trim();
    if (!recipient) {
      setError("Command Center #1 WhatsApp number not set. Save it in Device Sync settings first.");
      return;
    }
    setSendingAlert(true);
    setError(null);
    try {
      await sendWhatsAppAlert(recipient, buildExceptionPayload());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to send WhatsApp alert.");
    } finally {
      setSendingAlert(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-6">
      <div className="flex justify-between items-center border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-bold text-navy-950">Structured Incident Report</h3>
          <p className="text-xs text-slate-500">Record site security events with audit trail & client-ready summary</p>
        </div>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm font-medium text-slate-500 hover:text-navy-950">
            Cancel
          </button>
        )}
      </div>

      {error && <div className="p-4 rounded-2xl bg-rose-50 text-rose-700 text-sm font-medium">{error}</div>}
      {success && <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 text-sm font-medium">Incident reported and secured successfully!</div>}

      {showWhatsAppAlert && isCriticalException(category) && (
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 text-sm font-medium space-y-3">
          <p className="font-bold">🚨 Critical exception detected — route to Command Center #1 (Primary)</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-rose-700">Command Center #1</label>
            <input
              value={opsManagerPhone}
              onChange={(e) => setOpsManagerPhoneLocal(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>
          {routing.ccLine && (
            <p className="text-xs font-semibold text-rose-900 bg-white/80 border border-rose-200 rounded-xl px-3 py-1.5">
              {routing.ccLine}
            </p>
          )}
          <button
            type="button"
            onClick={() => void sendCriticalWhatsAppAlert(opsManagerPhone)}
            disabled={sendingAlert}
            className="w-full rounded-2xl bg-rose-600 text-white py-3 font-semibold hover:bg-rose-700 transition disabled:opacity-50 shadow-sm"
          >
            {sendingAlert ? "Sending Alert..." : "Send to Command Center #1 (Primary Default)"}
          </button>
          <div className="flex flex-wrap gap-2">
            {routing.backups.map((b) => (
              <button
                key={b.slot}
                type="button"
                onClick={() => void sendCriticalWhatsAppAlert(b.phone)}
                className="rounded-xl bg-white border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800"
              >
                Send to CC #{b.slot} (Backup)
              </button>
            ))}
            {routing.ccRecipients.filter((r) => r.phone).map((r) => (
              <button
                key={r.role}
                type="button"
                onClick={() => void sendCriticalWhatsAppAlert(r.phone)}
                className="rounded-xl bg-white border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900"
              >
                Send to {r.label}
              </button>
            ))}
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(buildExceptionPayload());
                  setCopiedCc(true);
                  window.setTimeout(() => setCopiedCc(false), 2000);
                } catch {}
              }}
              className="rounded-xl bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold"
            >
              {copiedCc ? "Copied!" : "Copy Alert + CC"}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Target Site</label>
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="w-full rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.clientName})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Incident Category</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as IncidentCategory)}
            className="w-full rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          >
            <option value="INTRUSION">Intrusion</option>
            <option value="THEFT_ATTEMPT">Theft Attempt</option>
            <option value="PROPERTY_DAMAGE">Property Damage</option>
            <option value="GUARD_MISCONDUCT">Guard Misconduct</option>
            <option value="MEDICAL_EMERGENCY">Medical Emergency</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
      </div>

      {/* Quick preset tags — 2-tap logging for integrity events */}
      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Quick Tags (tap to select)</label>
        <div className="flex flex-wrap gap-2">
          {(PRESET_TAGS[category] ?? []).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold border min-h-[36px] ${
                tags.includes(tag)
                  ? "bg-indigo-100 text-indigo-800 border-indigo-200"
                  : "bg-white border-slate-200 text-slate-700 hover:border-indigo-300"
              }`}
            >
              {tag}
            </button>
          ))}
          {tags.length > 0 && (
            <span className="text-[10px] font-semibold text-slate-500 self-center mt-1 sm:mt-0">
              {tags.join(", ")}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">GPS & Time Lock</label>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono bg-slate-100 px-3 py-2 rounded-xl text-slate-700 flex-1">
              {gpsLabel}
            </span>
            <button
              type="button"
              onClick={handleCaptureGps}
              className="rounded-xl bg-slate-900 text-white px-3 py-2 text-xs font-semibold hover:bg-slate-800 transition"
            >
              Lock GPS
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Police / OB Reference</label>
          <input
            type="text"
            value={policeObRef}
            onChange={(e) => setPoliceObRef(e.target.value)}
            placeholder="e.g. OB 45/25/12/2026"
            className="w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Internal Incident Summary (Full Details)</label>
        <textarea
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Detailed account of what happened..."
          className="w-full rounded-2xl border border-slate-200 p-4 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          required
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Action Taken</label>
        <textarea
          rows={2}
          value={actionTaken}
          onChange={(e) => setActionTaken(e.target.value)}
          placeholder="Response actions taken by supervisor / guards..."
          className="w-full rounded-2xl border border-slate-200 p-4 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
          required
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Client-Ready Summary (Sanitized text safe for client report)</label>
        <textarea
          rows={2}
          value={clientSafeSummary}
          onChange={(e) => setClientSafeSummary(e.target.value)}
          placeholder="Sanitized summary for client communication..."
          className="w-full rounded-2xl border border-slate-200 p-4 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
        />
      </div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pt-2">
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="clientNotified"
            checked={clientNotified}
            onChange={(e) => setClientNotified(e.target.checked)}
            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
          />
          <label htmlFor="clientNotified" className="text-sm font-medium text-slate-700">Client Notified</label>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">30-Second Internal Voice Note (optional)</label>
          <p className="text-[10px] text-slate-500 mb-2">Internal use only — never included in client reports.</p>
          {audioRecording ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-red-600 animate-pulse">🔴 REC {audioSeconds}s / 30s</span>
              <button
                type="button"
                onClick={stopAudioNote}
                className="rounded-xl bg-slate-200 text-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-300 transition"
              >
                Stop
              </button>
            </div>
          ) : audioNoteDataUrl ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-emerald-700">🎙️ Voice note recorded ({audioSeconds}s)</span>
              <button
                type="button"
                onClick={clearAudioNote}
                className="rounded-xl bg-rose-50 text-rose-700 px-3 py-1.5 text-xs font-semibold hover:bg-rose-100 transition"
              >
                Clear
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startAudioNote}
              disabled={loading}
              className="rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-800 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-100 transition disabled:opacity-50"
            >
              🎙️ Record Voice Note (30s)
            </button>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Attach Photo Evidence</label>
          <input type="file" accept="image/*" onChange={handlePhotoUpload} className="text-xs text-slate-500" />
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
        <button
          type="button"
          disabled={publishing || published}
          onClick={async () => {
            if (!summary.trim() && !clientSafeSummary.trim()) {
              setError("Please write summary text before publishing.");
              return;
            }
            try {
              setPublishing(true);
              const siteList = await listSites();
              const currentSite = siteList.find(s => s.id === siteId);
              const targetClientId = currentSite?.clientId || siteId;
              const safeText = clientSafeSummary.trim() || summary.trim() || `Sanitized Incident Report (${category})`;
              await publishEvent({
                clientId: targetClientId,
                siteId,
                timestampUtc: new Date().toISOString(),
                status: "INCIDENT",
                notes: safeText,
                category,
                inspectionSummary: `Category: ${category}. ${actionTaken ? `Action taken: ${actionTaken}` : ''}`,
              });
              setPublished(true);
            } catch (err: unknown) {
              setError(err instanceof Error ? err.message : "Failed to publish to client.");
            } finally {
              setPublishing(false);
            }
          }}
          className="rounded-2xl bg-emerald-600 text-white px-5 py-3 text-sm font-semibold hover:bg-emerald-700 transition shadow-sm disabled:opacity-50"
        >
          {published ? "✓ Published to Client" : publishing ? "Publishing..." : "Approve & Publish to Client"}
        </button>
        <button
          type="submit"
          disabled={loading}
          className="rounded-2xl bg-indigo-600 text-white px-6 py-3 text-sm font-semibold hover:bg-indigo-700 transition shadow-sm disabled:opacity-50"
        >
          {loading ? "Saving Report..." : "Submit Incident Report"}
        </button>
        {lastCreatedIncident && (
          <button
            type="button"
            disabled={exportPacket}
            onClick={() => {
              setExportPacket(true);
              exportInvestigationPacket(lastCreatedIncident);
            }}
            className="rounded-2xl bg-navy-900 text-white px-5 py-3 text-sm font-semibold hover:bg-navy-800 transition shadow-sm disabled:opacity-50"
          >
            {exportPacket ? "Packet Exported ✓" : "Export Investigation Packet"}
          </button>
        )}
      </div>
    </form>
  );
}
