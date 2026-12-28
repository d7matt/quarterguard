import { useState } from "react";
import type { MorningReportData } from "../../lib/reports";
import { formatDirectorReportForWhatsApp } from "../../lib/reports";
import { exportDirectorReportPdf } from "../../lib/pdfExport";
import { BrandMark } from "../BrandMark";
import { EmptyState } from "../EmptyState";

interface DirectorReportViewProps {
  report: MorningReportData;
  client: string;
  setClient: (c: string) => void;
  siteId: string;
  setSiteId: (s: string) => void;
  periodType: string;
  setPeriodType: (p: any) => void;
  customStart: string;
  setCustomStart: (s: string) => void;
  customEnd: string;
  setCustomEnd: (s: string) => void;
  clients: string[];
  sites: any[];
}

export function DirectorReportView({
  report,
  client,
  setClient,
  siteId,
  setSiteId,
  periodType,
  setPeriodType,
  customStart,
  setCustomStart,
  customEnd,
  setCustomEnd,
  clients,
  sites,
}: DirectorReportViewProps) {
  const [copied, setCopied] = useState(false);

  const copyWhatsApp = async () => {
    const text = formatDirectorReportForWhatsApp(report);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const printPdf = async () => {
    await exportDirectorReportPdf(report);
  };

  const empty = report.summary.totalCheckIns === 0;
  const dateStr = report.periodType === "today"
    ? new Date(report.generatedAtUtc).toLocaleDateString()
    : new Date(report.periodStartUtc).toLocaleDateString();
  const reportTitle = report.periodType === "today"
    ? `Today's Operations & Patrol Summary — ${dateStr}`
    : `Zamu Night Summary — ${dateStr}`;
  const statusText = report.isProvisional ? "PROVISIONAL" : "FINAL";
  const verifiedPosts = report.siteSummaries.filter((s) => s.logged > 0).length;
  const totalPosts = report.siteSummaries.length;
  const totalMissed = report.summary.totalMissed;
  const partialCount = report.siteSummaries.filter((s) => s.logged > 0 && s.logged < s.expected).length;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-sm">
            <span className="block text-slate-600 mb-1">Client</span>
            <select value={client} onChange={(e) => setClient(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2">
              <option value="all">All clients</option>
              {clients.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-slate-600 mb-1">Site</span>
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2">
              <option value="all">All sites</option>
              {sites
                .filter((s) => client === "all" || s.clientName === client)
                .map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-slate-600 mb-1">Period</span>
            <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2">
              <option value="last_night">Last night (20:00–06:00)</option>
              <option value="today">Today</option>
              <option value="last_24h">Last 24 hours</option>
              <option value="custom">Custom range</option>
            </select>
          </label>
          {periodType === "custom" && (
            <>
              <label className="text-sm">
                <span className="block text-slate-600 mb-1">Start</span>
                <input type="datetime-local" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2" />
              </label>
              <label className="text-sm">
                <span className="block text-slate-600 mb-1">End</span>
                <input type="datetime-local" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2" />
              </label>
            </>
          )}
        </div>
      </div>

      {/* 5-Line Top Summary Card (Director Report) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10" />
            <div>
              <p className="font-bold text-navy-950">{report.psoCompanyName}</p>
              <p className="text-xs text-slate-500">Director Internal Report (Exception-First)</p>
            </div>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-semibold ${report.isProvisional ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
            {statusText}
          </span>
        </div>

        {/* Exact 5-line summary block */}
        <div className="rounded-2xl bg-slate-900 text-slate-100 p-4 font-mono text-xs space-y-1.5 shadow-inner">
          <p className="font-semibold text-emerald-400">{reportTitle} ({statusText} | {report.summary.totalLogged}/{report.summary.totalExpected} logs)</p>
          <p>VERIFIED: {verifiedPosts}/{totalPosts} posts | MISSED: {totalMissed} | PARTIAL: {partialCount}</p>
          <p>FLAGS: {report.unverifiedScansCount} unverified scans</p>
          <p>LOG PROBLEMS: {report.logGapsCount} gaps / {report.quarantinedCount} quarantined</p>
          <p className="text-amber-300 font-bold">*Action today:* ❌ {totalMissed} missed, ⚠️ {report.unverifiedScansCount} unverified, 🚨 {report.summary.incidentsCount} incidents</p>
        </div>
      </div>

      {empty ? (
        <EmptyState title="No logs for this period" description="There are no patrol logs on this device for the selected report period." />
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Total check-ins</p>
              <p className="text-2xl font-bold text-navy-950">{report.summary.totalCheckIns}</p>
              <p className="text-[0.6875rem] text-slate-400">Expected: {report.summary.totalExpected}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Unique guards</p>
              <p className="text-2xl font-bold text-navy-950">{report.summary.uniqueGuardsCount}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Incidents</p>
              <p className="text-2xl font-bold text-red-700">{report.summary.incidentsCount}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Late reliefs</p>
              <p className="text-2xl font-bold text-amber-700">{report.summary.lateReliefsCount}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Coverage</p>
              <p className="text-2xl font-bold text-emerald-700">{report.summary.coveragePercentage}%</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">Unverified scans</p>
              <p className="text-2xl font-bold text-amber-800">{report.unverifiedScansCount}</p>
            </div>
          </div>

          {/* Exception-First Details */}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
            <h2 className="text-sm font-semibold text-navy-950">Exception-First Log &amp; Incident Breakdown</h2>
            {report.exceptions.length > 0 && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-3 space-y-2">
                <p className="text-xs font-bold text-red-800 uppercase tracking-wide">Prioritized Exceptions (Incidents First)</p>
                {report.exceptions.map((ex) => (
                  <div key={ex.id} className="text-xs text-red-950 flex items-start justify-between border-b border-red-200/60 pb-1">
                    <div>
                      <span className="font-semibold">{ex.siteName}</span> · {ex.guardName} ({ex.status})
                      {ex.notes && <div className="text-red-800 italic mt-0.5">“{ex.notes}”</div>}
                    </div>
                    <span className="text-[0.6875rem] text-red-700 shrink-0">{new Date(ex.timestampUtc).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            )}

            <ul className="space-y-2 pt-1">
              {report.logDetails.map((l) => (
                <li key={l.id} className={`text-sm border-b border-slate-100 pb-2 ${l.status !== "ALL_CLEAR" ? "bg-red-50/50 rounded-xl p-2.5" : "px-1"}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-navy-950">{l.siteName} · {l.guardName} <span className="text-xs text-slate-500 font-normal">({l.badgeForceId})</span></span>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${l.status === "INCIDENT" ? "bg-red-100 text-red-800" : l.status === "RELIEF_LATE" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{l.status}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span>{new Date(l.timestampUtc).toLocaleString()}</span>
                    <span>• {l.locationSummary}</span>
                    <span>• Source: {l.source}</span>
                  </div>
                  {l.notes && <p className="text-xs text-slate-700 mt-1 italic">Note: {l.notes}</p>}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        <button onClick={copyWhatsApp} className="flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition">
          {copied ? "✓ Copied Director Report!" : "Copy Director Report for WhatsApp"}
        </button>
        <button onClick={printPdf} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-navy-950 shadow-sm hover:bg-slate-50 transition">
          Print / PDF
        </button>
      </div>
    </div>
  );
}
