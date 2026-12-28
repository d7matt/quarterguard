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

export function ClientReportView({ report }: { report?: any; client?: string; setClient?: any; clients?: string[] }) {
  const [incidents, setIncidents] = useState<StructuredIncident[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [publishedEvents, setPublishedEvents] = useState<PublishedClientEvent[]>([]);
  const [invoiceProof, setInvoiceProof] = useState<InvoiceProofDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishedIds, setPublishedIds] = useState<Set<string>>(new Set());
  const [publishingLog, setPublishingLog] = useState(false);
  const [logPublished, setLogPublished] = useState(false);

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

  function handleCopyCleanReport(incident: StructuredIncident) {
    const site = siteMap.get(incident.siteId);
    const text = formatClientIncidentReport(incident, site ? site.name : "Unknown Site");
    navigator.clipboard.writeText(text);
    setCopiedId(incident.incidentId);
    setTimeout(() => setCopiedId(null), 2500);
  }

  async function handlePublishIncident(incident: StructuredIncident) {
    const site = siteMap.get(incident.siteId);
    const eventInput = {
      clientId: site?.clientId || incident.siteId,
      siteId: incident.siteId,
      timestampUtc: incident.occurredAtUtc,
      status: "INCIDENT" as const,
      notes: incident.clientSafeSummary,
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
            notes: log.status === "ALL_CLEAR" ? "Patrol Check-In Verified" : (log.notes || "Patrol Check-In"),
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
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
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
                      className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold hover:bg-indigo-700 transition shadow-sm"
                    >
                      {copiedId === inc.incidentId ? "Copied Clean Report!" : "Copy Clean Report for Client"}
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-2xl space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase">Client-Safe Summary</p>
                    <p className="text-sm font-medium text-navy-950">{inc.clientSafeSummary}</p>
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
                  <td className="p-4 font-bold text-indigo-600">{row.complianceRate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
