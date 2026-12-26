import { useMemo, useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { listSites, listGuards, listLogs } from "../../storage/dataService";
import { ScreenHeader } from "../ScreenHeader";
import type { Site, CheckInLog, Guard } from "../../types/domain";
import { generateMorningReport, type ReportPeriodType, getPoliceLicencePackData } from "../../lib/reports";
import { DirectorReportView } from "./DirectorReportView";
import { ClientReportView } from "./ClientReportView";

export function MorningReport() {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [licencePack, setLicencePack] = useState<any>(null);

  const [activeTab, setActiveTab] = useState<"director" | "client" | "compliance">("director");
  const [client, setClient] = useState<string>("all");
  const [siteId, setSiteId] = useState<string>("all");
  const [periodType, setPeriodType] = useState<ReportPeriodType>("last_night");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  useEffect(() => {
    (async () => {
      const [s, g, l, lp] = await Promise.all([listSites(), listGuards(), listLogs(), getPoliceLicencePackData()]);
      setSites(s);
      setGuards(g);
      setLogs(l);
      setLicencePack(lp);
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
        <button
          onClick={() => setActiveTab("compliance")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "compliance"
              ? "bg-white text-navy-950 shadow-sm"
              : "text-slate-600 hover:text-navy-950"
          }`}
        >
          📋 Police Licence Pack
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
      ) : activeTab === "client" ? (
        <ClientReportView
          report={report}
          client={client}
          setClient={setClient}
          clients={clients}
        />
      ) : (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-6">
          <div className="flex justify-between items-start">
            <div>
              <h3 className="text-xl font-bold text-navy-950">Uganda Police Licence-Ready Compliance Pack</h3>
              <p className="text-sm text-slate-500">Annual inspection data for the Uganda Police Force (UPF).</p>
            </div>
            <button 
              onClick={async () => {
                const csv = `Metric,Value\nTotal Active Guards,${licencePack.totalGuards}\nVerified NIN/Vetting,${licencePack.vettedCount}\nNSSF Compliant,${licencePack.nssfCount}\nActive Sites,${licencePack.activeSites}\nFirearm Movements (30d),${licencePack.firearmMovementCount}\nCompliance Status,${licencePack.complianceStatus}`;
                const blob = new Blob([csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                const fileName = `Police_Licence_Pack_${new Date().toISOString().slice(0,10)}.csv`;
                 if (Capacitor.isNativePlatform()) {
                   try {
                     const savedFile = await Filesystem.writeFile({ path: fileName, data: btoa(csv), directory: Directory.Cache });
                     await Share.share({ title: "Police Licence Pack CSV", url: savedFile.uri, dialogTitle: "Share CSV" });
                     return;
                   } catch (err) { console.warn("Native CSV share failed, falling back", err); }
                 }
                 a.download = fileName;
                a.click();
              }}
              className="bg-emerald-700 text-white text-xs font-bold py-2 px-4 rounded-xl hover:bg-emerald-800"
            >
              Export Inspection CSV
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">Guard Vetting (NIN)</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.vettedCount} / {licencePack.totalGuards}</p>
              <p className="text-xs text-emerald-600 font-semibold">{licencePack.vettedPercentage}% Verified</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">NSSF Compliance</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.nssfCount} / {licencePack.totalGuards}</p>
              <p className="text-xs text-slate-500">Active contributions verified</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">Firearm Movement</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.firearmMovementCount}</p>
              <p className="text-xs text-slate-500">Total ledger movements tracked</p>
            </div>
          </div>

          <div className="p-4 bg-amber-50 border border-amber-100 rounded-2xl">
            <h4 className="text-sm font-bold text-amber-900 flex items-center gap-2">
              <span>👮</span> Police Inspector's Note
            </h4>
            <p className="text-xs text-amber-800 mt-1">
              This report bundles personnel vetting (UPF Form 12), NSSF compliance proof, and firearm ledger summaries as required by the Private Security Organizations (PSO) control guidelines. 
              Current status: <span className="font-bold underline">{licencePack.complianceStatus}</span>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
