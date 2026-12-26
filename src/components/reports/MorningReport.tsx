import { useMemo, useState, useEffect } from "react";
import { listSites, listGuards, listLogs } from "../../storage/dataService";
import { ScreenHeader } from "../ScreenHeader";
import type { Site, CheckInLog, Guard } from "../../types/domain";
import { generateMorningReport, type ReportPeriodType } from "../../lib/reports";
import { DirectorReportView } from "./DirectorReportView";
import { ClientReportView } from "./ClientReportView";

export function MorningReport() {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<"director" | "client">("director");
  const [client, setClient] = useState<string>("all");
  const [siteId, setSiteId] = useState<string>("all");
  const [periodType, setPeriodType] = useState<ReportPeriodType>("last_night");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  useEffect(() => {
    (async () => {
      const [s, g, l] = await Promise.all([listSites(), listGuards(), listLogs()]);
      setSites(s);
      setGuards(g);
      setLogs(l);
      setLoading(false);
    })();
  }, []);

  const clients = useMemo(() => Array.from(new Set(sites.map((s) => s.clientName))), [sites]);

  const report = useMemo(() => {
    return generateMorningReport({
      sites,
      guards,
      logs,
      clientName: client === "all" ? undefined : client,
      siteId: siteId === "all" ? undefined : siteId,
      period: {
        type: periodType,
        customStartUtc: customStart ? new Date(customStart).toISOString() : undefined,
        customEndUtc: customEnd ? new Date(customEnd).toISOString() : undefined,
      },
      psoCompanyName: "QuarterGuard — Operations systems for security companies",
    });
  }, [sites, guards, logs, client, siteId, periodType, customStart, customEnd]);

  if (loading) return <div className="p-4">Loading report…</div>;

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Morning & Shift Reports"
        description="Two-tier reports: Director Report (Internal, Exception-First) and Client Report (External, Strictly Sanitized)."
      />

      {/* Tabs */}
      <div className="flex rounded-2xl bg-slate-100 p-1.5 border border-slate-200">
        <button
          onClick={() => setActiveTab("director")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "director"
              ? "bg-white text-navy-950 shadow-sm"
              : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🚨 Director Report (Internal)
        </button>
        <button
          onClick={() => setActiveTab("client")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "client"
              ? "bg-white text-navy-950 shadow-sm"
              : "text-slate-600 hover:text-navy-950"
          }`}
        >
          🏢 Client Report (External)
        </button>
      </div>

      {activeTab === "director" ? (
        <DirectorReportView
          report={report}
          client={client}
          setClient={setClient}
          siteId={siteId}
          setSiteId={setSiteId}
          periodType={periodType}
          setPeriodType={setPeriodType}
          customStart={customStart}
          setCustomStart={setCustomStart}
          customEnd={customEnd}
          setCustomEnd={setCustomEnd}
          clients={clients}
          sites={sites}
        />
      ) : (
        <ClientReportView
          report={report}
          client={client}
          setClient={setClient}
          clients={clients}
        />
      )}
    </div>
  );
}
