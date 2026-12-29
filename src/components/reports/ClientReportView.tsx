/**
 * Client Incident & Invoice Proof Report Component
 * Displays clean client incident summaries and monthly invoice proof tables.
 */

import { useEffect, useState, useCallback } from "react";
import type { StructuredIncident, Site } from "../../types/domain";
import { listIncidents } from "../../storage/repositories/incidents";
import { listSites } from "../../storage/repositories/sites";
import { formatClientIncidentReport, computeMonthlyInvoiceProof, type InvoiceProofDTO } from "../../lib/reports";

import { listPublishedEvents, publishEvent } from "../../storage/repositories/publishedEvents";
import type { PublishedClientEvent } from "../../types/domain";
import { exportServiceCertificatePdf } from "../../lib/pdfExport";
import { getAuthContext } from "../../lib/auth";

export function ClientReportView({ report, client, setClient, clients }: { report?: any; client?: string; setClient?: (c: string) => void; clients?: string[] }) {
  const [incidents, setIncidents] = useState<StructuredIncident[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [publishedEvents, setPublishedEvents] = useState<PublishedClientEvent[]>([]);
  const [invoiceProof, setInvoiceProof] = useState<InvoiceProofDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [publishingLog, setPublishingLog] = useState(false);
  const [logPublished, setLogPublished] = useState(false);
  const [exportingCert, setExportingCert] = useState(false);
  const [certNotice, setCertNotice] = useState<string | null>(null);
  const [certPeriodMode, setCertPeriodMode] = useState<"monthly" | "weekly">("monthly");

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [incList, sList, pubList] = await Promise.all([
        listIncidents(),
        listSites(),
        listPublishedEvents(),
      ]);
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
      const lastDay = String(new Date(year, month, 0).getDate()).padStart(2, "0");
      const startOfMonth = `${monthPrefix}-01`;
      const endOfMonth = `${monthPrefix}-${lastDay}`;
      const proof = await computeMonthlyInvoiceProof(startOfMonth, endOfMonth);

      setIncidents(incList);
      setSites(sList);
      setPublishedEvents(pubList);
      setInvoiceProof(proof);
    } catch (err) {
      console.error("Failed to load client report data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const availableClients = clients && clients.length > 0
    ? clients
    : Array.from(new Set(sites.map((s) => s.clientName)));
  const selectedClientName = client && client !== "all" ? client : (availableClients[0] || "All Clients");

  function getCertificatePeriodLabel(): string {
    const now = new Date();
    const year = now.getFullYear();
    if (certPeriodMode === "monthly") {
      return `${year}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    }
    const startOfYear = new Date(year, 0, 1);
    const days = Math.floor((now.getTime() - startOfYear.getTime()) / (24 * 60 * 60 * 1000));
    const week = Math.ceil((days + startOfYear.getDay() + 1) / 7);
    return `${year}-W${String(week).padStart(2, "0")}`;
  }

  async function handleExportCertificate() {
    setExportingCert(true);
    setCertNotice(null);
    try {
      const targetSites = sites.filter(
        (s) => s.active && (selectedClientName === "All Clients" || s.clientName === selectedClientName),
      );
      const targetSiteIds = new Set(targetSites.map((s) => s.id));
      const relevantProof = invoiceProof.filter((p) => targetSiteIds.has(p.siteId));
      const scheduledShifts = relevantProof.reduce((sum, p) => sum + p.scheduledShifts, 0);
      const verifiedShifts = relevantProof.reduce((sum, p) => sum + p.verifiedShifts, 0);
      const patrolRatePercent =
        scheduledShifts > 0 ? Math.min(100, Math.round((verifiedShifts / scheduledShifts) * 100)) : 0;

      const approvedIncidentCount = publishedEvents.filter(
        (ev) => ev.status === "INCIDENT" && targetSiteIds.has(ev.siteId),
      ).length;

      const auth = getAuthContext();
      const companyId = auth?.membership?.companyId || "comp-local";
      const clientId = targetSites[0]?.clientId || selectedClientName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const periodLabel = getCertificatePeriodLabel();

      const res = await exportServiceCertificatePdf({
        companyId,
        companyName: "QuarterGuard — Zamu Security Operations",
        clientId,
        clientName: selectedClientName,
        periodLabel,
        sitesCovered: targetSites.map((s) => s.name),
        scheduledShifts,
        verifiedShifts,
        patrolRatePercent,
        approvedIncidentCount,
      });

      setCertNotice(`Certificate exported (${res.shortHash}) • ${res.qrPayload}`);
    } catch (err: any) {
      setCertNotice(`Failed to generate certificate: ${err?.message ?? err}`);
    } finally {
      setExportingCert(false);
    }
  }

  function handleCopyCleanReport(incident: StructuredIncident) {
    const site = siteMap.get(incident.siteId);
    const text = formatClientIncidentReport(incident, site ? site.name : "Unknown Site");
    navigator.clipboard.writeText(text);
    setCopiedId(incident.incidentId);
    setTimeout(() => setCopiedId(null), 2500);
  }

  async function handlePublishIncident(incident: StructuredIncident) {
    const safeSummary = (incident.clientSafeSummary ?? "").trim();
    if (!safeSummary) {
      alert("Please add an explicit Client-Safe Summary before publishing this incident to the client.");
      return;
    }
    const site = siteMap.get(incident.siteId);
    const eventInput = {
      clientId: site?.clientId || incident.siteId,
      siteId: incident.siteId,
      timestampUtc: incident.occurredAtUtc,
      status: "INCIDENT" as const,
      notes: safeSummary,
      category: incident.category,
      inspectionSummary: `Action taken: ${incident.actionTaken}${incident.policeObRef ? ` | Police OB: ${incident.policeObRef}` : ''}`,
    };
    const id = await publishEvent(eventInput);
    setPublishedEvents((prev) => [...prev, { id, ...eventInput }]);
    setPublishedIds((prev) => new Set(prev).add(incident.incidentId));
  }

  async function handlePublishPatrolLogs() {
    if (!report || !report.logDetails) return;
    setPublishingLog(true);
    try {
      for (const log of report.logDetails) {
        const site = sites.find((s) => s.name === log.siteName);
        if (site) {
          await publishEvent({
            clientId: site.clientId,
            siteId: site.id,
            timestampUtc: log.timestampUtc,
            status: log.status,
            notes:
              log.status === "ALL_CLEAR"
                ? "Patrol Check-In Verified"
                : log.status === "INCIDENT"
                  ? "Security incident logged — awaiting supervisor client-safe summary."
                  : "Patrol Check-In Logged",
            inspectionSummary: `Verified patrol check-in at ${new Date(log.timestampUtc).toLocaleTimeString()}`,
          });
        }
      }
      setLogPublished(true);
    } finally {
      setPublishingLog(false);
    }
  }

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading Client Reports...</div>;
  }

  return (
    <div className="space-y-8">
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-xl font-bold text-navy-950">Client-Ready Incident Reports</h2>
            <p className="text-sm text-slate-500">Sanitized incident summaries ready to copy and share with clients (internal notes omitted). Built by Zamu (by QuarterGuard).</p>
          </div>
          {report && report.logDetails && report.logDetails.length > 0 && (
            <button
              onClick={handlePublishPatrolLogs}
              disabled={publishingLog || logPublished}
              className="shrink-0 rounded-2xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-bold hover:bg-emerald-700 transition shadow-sm disabled:opacity-50"
            >
              {logPublished ? "✓ Patrol Logs Published to Client" : publishingLog ? "Publishing..." : "Approve & Publish Patrol Logs"}
            </button>
          )}
        </div>

        {/* V4.3.0 Verifiable QR Service Certificate */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {setClient && availableClients.length > 0 && (
              <select
                value={client || "all"}
                onChange={(e) => setClient(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-navy-950"
              >
                <option value="all">All Clients ({availableClients[0]})</option>
                {availableClients.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}
            <select
              value={certPeriodMode}
              onChange={(e) => setCertPeriodMode(e.target.value as "monthly" | "weekly")}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-navy-950"
            >
              <option value="monthly">Monthly Certificate</option>
              <option value="weekly">Weekly Certificate</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => void handleExportCertificate()}
            disabled={exportingCert}
            className="rounded-2xl bg-navy-950 text-white px-4 py-2.5 text-xs font-bold hover:bg-navy-900 transition shadow-sm disabled:opacity-50 min-h-[42px]"
          >
            {exportingCert ? "Generating Certificate…" : "Download Verifiable Service Certificate (PDF)"}
          </button>
        </div>
        {certNotice && (
          <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 break-all">
            {certNotice}
          </p>
        )}
      </div>

      <div className="space-y-4">
        {incidents.length === 0 ? (
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 text-center text-sm text-slate-500">
            No structured incidents recorded yet.
          </div>
        ) : (
          incidents.map((inc) => {
            const site = siteMap.get(inc.siteId);
            const isApprovedPublished =
              publishedIds.has(inc.incidentId) ||
              publishedEvents.some(
                (ev) => ev.siteId === inc.siteId && ev.timestampUtc === inc.occurredAtUtc && ev.status === "INCIDENT",
              );
            return (
              <div key={inc.incidentId} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <div>
                    <h3 className="text-base font-bold text-navy-950">{site ? site.name : "Unknown Site"}</h3>
                    <p className="text-xs text-slate-500">{new Date(inc.occurredAtUtc).toLocaleString()} · Category: {inc.category}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handlePublishIncident(inc)}
                      disabled={isApprovedPublished}
                      className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-700 transition shadow-sm disabled:opacity-50"
                    >
                      {isApprovedPublished ? "✓ Published" : "Approve & Publish to Client"}
                    </button>
                    <button
                      onClick={() => handleCopyCleanReport(inc)}
                      className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-semibold hover:bg-emerald-700 transition shadow-sm"
                    >
                      {copiedId === inc.incidentId ? "Copied Clean Report!" : "Copy Clean Report for Client"}
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-2xl space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase">Client-Safe Summary</p>
                    <p className="text-sm font-medium text-navy-950">
                      {inc.clientSafeSummary?.trim() ? (
                        inc.clientSafeSummary
                      ) : (
                        <span className="italic text-amber-700">No client-safe summary written yet.</span>
                      )}
                    </p>
                  </div>
                  {isApprovedPublished && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase">Action Taken</p>
                      <p className="text-sm font-medium text-navy-950">{inc.actionTaken}</p>
                    </div>
                  )}
                  {inc.policeObRef && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase">Police OB Reference</p>
                      <p className="text-sm font-medium text-navy-950">{inc.policeObRef}</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-6 border-b border-slate-100">
          <h3 className="text-lg font-bold text-navy-950">Monthly Invoice Proof Summary</h3>
          <p className="text-xs text-slate-500">Scheduled vs Verified guard shifts per client for invoice attachment</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/50 text-slate-500 font-semibold text-xs uppercase tracking-wider">
                <th className="p-3">Client / Site</th>
                <th className="p-3">Sched.</th>
                <th className="p-3">Verified</th>
                <th className="p-3">Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoiceProof.map((row) => (
                <tr key={row.siteId} className="hover:bg-slate-50/50 transition">
                  <td className="p-4">
                    <p className="font-bold text-navy-950">{row.clientName}</p>
                    <p className="text-xs text-slate-500">{row.siteName}</p>
                  </td>
                  <td className="p-4 text-slate-700 font-mono">{row.scheduledShifts}</td>
                  <td className="p-4 text-slate-700 font-mono">{row.verifiedShifts}</td>
                  <td className="p-4 font-bold text-emerald-600">{row.complianceRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
