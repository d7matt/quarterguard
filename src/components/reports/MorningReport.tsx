import { useMemo, useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { listSites, listGuards, listLogs, listRosterAssignments } from "../../storage/dataService";
import { listIncidents } from "../../storage/repositories/incidents";
import { listAllPayStatements } from "../../storage/repositories/payStatements";
import {
  getOpsManagerPhone,
  QUARTERGUARD_SOFTWARE_SUPPORT_LABEL,
  QUARTERGUARD_SOFTWARE_SUPPORT_PHONE,
} from "../../lib/whatsapp";
import { triggerAutomaticSosAlert } from "../../lib/sosAlert";
import { getAuthContext } from "../../lib/auth";
import { getIncidentPhotoSignedUrl } from "../../lib/incidentMedia";
import { buildMobileMoneyDisbursementBatches, exportMobileMoneyCsv } from "../../lib/momoExport";
import { ScreenHeader } from "../ScreenHeader";
import type { Site, CheckInLog, Guard, StructuredIncident, RosterAssignment, PayStatement } from "../../types/domain";
import { generateMorningReport, type ReportPeriodType, getPoliceLicencePackData } from "../../lib/reports";
import { DirectorReportView } from "./DirectorReportView";
import { ClientReportView } from "./ClientReportView";
import { SiteProfitabilityCard } from "./SiteProfitabilityCard";
import { BackupRestorePanel } from "../sites/BackupRestorePanel";

type MorningReportProps = {
  subState?: string;
  unpaidBalance?: number;
};

function IncidentPhotoPreview({ incident }: { incident: StructuredIncident }) {
  const [signedUrl, setSignedUrl] = useState<string | undefined>(incident.photoDataUrl);
  const [loadingPhoto, setLoadingPhoto] = useState(false);

  useEffect(() => {
    let active = true;
    const remotePath = incident.photoPath ?? incident.photoUrl;
    if (!remotePath) {
      setSignedUrl(incident.photoDataUrl);
      return;
    }
    setLoadingPhoto(true);
    getIncidentPhotoSignedUrl(remotePath)
      .then((url) => {
        if (!active) return;
        setSignedUrl(url ?? incident.photoDataUrl);
      })
      .finally(() => {
        if (active) setLoadingPhoto(false);
      });
    return () => {
      active = false;
    };
  }, [incident.photoPath, incident.photoUrl, incident.photoDataUrl]);

  if (!incident.photoPath && !incident.photoUrl && !incident.photoDataUrl) return null;
  if (loadingPhoto && !signedUrl) {
    return <p className="text-[11px] text-slate-500">Loading photo evidence…</p>;
  }
  if (!signedUrl) {
    return (
      <p className="text-[11px] text-slate-500 italic">
        Photo attached (connect to internet to view encrypted preview).
      </p>
    );
  }
  return (
    <img
      src={signedUrl}
      alt={`Incident ${incident.category} evidence`}
      className="mt-2 max-h-48 w-full max-w-xs rounded-xl border border-slate-200 object-cover"
    />
  );
}

export function MorningReport({ subState, unpaidBalance }: MorningReportProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [incidents, setIncidents] = useState<StructuredIncident[]>([]);
  const [rosters, setRosters] = useState<RosterAssignment[]>([]);
  const [payStatements, setPayStatements] = useState<PayStatement[]>([]);
  const [loading, setLoading] = useState(true);
  const [licencePack, setLicencePack] = useState<any>(null);
  const [momoMonthKey, setMomoMonthKey] = useState("");
  const [momoAckOnly, setMomoAckOnly] = useState(false);
  const [sosBanner, setSosBanner] = useState<string | null>(null);

  const authRole = getAuthContext()?.membership?.role;
  const canExportMomo = authRole === "DIRECTOR" || authRole === "REGIONAL_MANAGER";

  const [activeTab, setActiveTab] = useState<"director" | "client" | "compliance">("director");
  const [client, setClient] = useState<string>("all");
  const [siteId, setSiteId] = useState<string>("all");
  const [periodType, setPeriodType] = useState<ReportPeriodType>("last_night");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  // Show restriction banner / block exports if subscription not active
  const isSubscriptionRestricted = subState === 'RESTRICTED';
  const isSubscriptionSuspended = subState === 'SUSPENDED';

  useEffect(() => {
    (async () => {
      const [s, g, l, inc, ros, ps, lp] = await Promise.all([
        listSites(),
        listGuards(),
        listLogs(),
        listIncidents(),
        listRosterAssignments(),
        listAllPayStatements(),
        getPoliceLicencePackData(),
      ]);
      setSites(s);
      setGuards(g);
      setLogs(l);
      setIncidents(inc);
      setRosters(ros);
      setPayStatements(ps);
      if (ps.length > 0) {
        setMomoMonthKey((prev) => prev || ps[0].monthLabel || "");
      }
      setLicencePack(lp);
      setLoading(false);
    })();
  }, []);

  const clients = useMemo(() => Array.from(new Set(sites.map((s) => s.clientName))), [sites]);

  const payMonths = useMemo(
    () => Array.from(new Set(payStatements.map((p) => p.monthLabel).filter(Boolean))),
    [payStatements],
  );

  const momoBatch = useMemo(() => {
    const activeMonth = momoMonthKey || payMonths[0] || "";
    return buildMobileMoneyDisbursementBatches(guards, payStatements, activeMonth, {
      acknowledgedOnly: momoAckOnly,
    });
  }, [guards, payStatements, momoMonthKey, payMonths, momoAckOnly]);

  const report = useMemo(() => {
    return generateMorningReport({
      sites,
      guards,
      logs,
      incidents,
      clientName: client === "all" ? undefined : client,
      siteId: siteId === "all" ? undefined : siteId,
      period: {
        type: periodType,
        customStartUtc: customStart ? new Date(customStart).toISOString() : undefined,
        customEndUtc: customEnd ? new Date(customEnd).toISOString() : undefined,
      },
      psoCompanyName: "QuarterGuard — Operations systems for security companies",
    });
  }, [sites, guards, logs, incidents, client, siteId, periodType, customStart, customEnd]);

  // ---- Subscription enforcement overlay ----
  if (isSubscriptionSuspended) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white p-8 text-center">
        <div className="w-20 h-20 bg-red-600 rounded-full flex items-center justify-center mb-6 animate-pulse">
          <span className="text-4xl font-bold">🚫</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">Account Suspended</h1>
        <p className="text-slate-200 mb-6 text-lg">Overdue Subscription — Balance Due</p>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 w-full max-w-sm mb-8">
          <p className="text-sm text-slate-500 uppercase tracking-wider mb-1">Unpaid Balance</p>
          <p className="text-2xl font-mono font-bold text-red-400">{(unpaidBalance ?? 0).toLocaleString()} UGX</p>
          <p className="mt-4 text-sm font-semibold text-slate-200">{QUARTERGUARD_SOFTWARE_SUPPORT_LABEL}: +256 762 900 282</p>
        </div>
        {sosBanner && (
          <div role="status" className="w-full max-w-sm mb-3 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-bold text-white tracking-wide">
            {sosBanner}
          </div>
        )}
        <button
          onClick={() => {
            const auth = getAuthContext();
            void triggerAutomaticSosAlert({
              triggeredByRole: auth?.membership?.role ?? "DIRECTOR",
              triggeredById: auth?.userId ?? auth?.email ?? "MORNING_REPORT_SUSPENDED",
              dutyOfficerPhone: getOpsManagerPhone() || null,
            }).then((res) => setSosBanner(res.bannerMessage));
          }}
          className="w-full max-w-sm py-4 bg-red-600 hover:bg-red-700 rounded-xl font-bold text-lg transition-colors"
        >
          Emergency SOS Only
        </button>
      </div>
    );
  }

  if (isSubscriptionRestricted) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-amber-950 text-amber-100 p-8 text-center">
        <div className="w-20 h-20 bg-amber-600 rounded-full flex items-center justify-center mb-6 animate-pulse">
          <span className="text-4xl font-bold">⚠️</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">Subscription Restricted</h1>
        <p className="text-amber-800 mb-6 text-lg">
          Your subscription is in Grace Period / Restricted state (Days 1–21 overdue). Please settle invoice to restore full access.
        </p>
        <div className="bg-slate-900 border border-amber-300 rounded-xl p-6 w-full max-w-sm mb-8">
          <p className="text-sm text-amber-400 uppercase tracking-wider mb-1">Unpaid Balance</p>
          <p className="text-2xl font-mono font-bold text-amber-300">{(unpaidBalance ?? 0).toLocaleString()} UGX</p>
          <p className="mt-4 text-sm text-amber-200">
            Pay via MTN MoMo or Bank transfer to restore PDF/CSV exports and +Add buttons.
          </p>
        </div>
        <button
          onClick={() => window.location.href = `tel:${QUARTERGUARD_SOFTWARE_SUPPORT_PHONE}`}
          className="w-full max-w-sm py-3 bg-amber-600 hover:bg-amber-700 rounded-xl font-bold text-lg transition-colors mb-4"
        >
          Contact {QUARTERGUARD_SOFTWARE_SUPPORT_LABEL}
        </button>
      </div>
    );
  }

  // If restricted or suspended, block normal UI
  if (isSubscriptionRestricted || isSubscriptionSuspended) {
    // Blocked UI shown above — never reached
    return <div className="p-4">Subscription enforcement overlay active</div>;
  }

  if (loading) return <div className="p-4">Loading report…</div>;

  return (
    <div className="space-y-4 pb-24">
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
          }`}>
          🚨 Director Report (Internal)
        </button>
        <button
          onClick={() => setActiveTab("client")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "client"
              ? "bg-white text-navy-950 shadow-sm"
              : "text-slate-600 hover:text-navy-950"
          }`}>
          🏢 Client Report (External)
        </button>
        <button
          onClick={() => setActiveTab("compliance")}
          className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-semibold transition ${
            activeTab === "compliance"
              ? "bg-white text-navy-950 shadow-sm"
              : "text-slate-600 hover:text-navy-950"
          }`}>
          📋 Police Licence Pack
        </button>
      </div>

      {activeTab === "director" ? (
        <div className="space-y-4">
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
          {incidents.length > 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
              <div>
                <h3 className="text-base font-bold text-navy-950">Incident Details &amp; Photo Evidence</h3>
                <p className="text-xs text-slate-500">
                  Signed evidence previews load freshly when online. Local queued photos remain visible offline.
                </p>
              </div>
              <div className="space-y-3">
                {incidents
                  .filter((inc) => siteId === "all" || inc.siteId === siteId)
                  .slice(0, 10)
                  .map((inc) => {
                    const site = sites.find((s) => s.id === inc.siteId);
                    return (
                      <div key={inc.incidentId} className="rounded-2xl border border-slate-100 bg-slate-50 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-navy-950">
                            {site?.name ?? "Unknown Site"} · {inc.category}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {new Date(inc.occurredAtUtc).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">{inc.summary}</p>
                        {inc.actionTaken && (
                          <p className="text-[11px] text-slate-600">Action: {inc.actionTaken}</p>
                        )}
                        <IncidentPhotoPreview incident={inc} />
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
          {canExportMomo && (
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-base font-bold text-navy-950">
                    Export MTN MoMo &amp; Airtel Bulk Payout CSV
                  </h3>
                  <p className="text-xs text-slate-500">
                    Portal-ready bulk disbursement files with normalized 2567XXXXXXXX numbers. Excludes inactive/offboarded guards and zero payouts.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {payMonths.length > 0 && (
                    <select
                      value={momoMonthKey || payMonths[0] || ""}
                      onChange={(e) => setMomoMonthKey(e.target.value)}
                      className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-navy-950"
                      aria-label="Payroll month"
                    >
                      {payMonths.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={momoAckOnly}
                      onChange={(e) => setMomoAckOnly(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                    />
                    PIN-acknowledged only
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <div>
                    <p className="text-xs font-bold uppercase text-amber-800">MTN MoMo Batch</p>
                    <p className="text-xl font-black text-navy-950">
                      {momoBatch.mtnTotalUgx.toLocaleString()} UGX
                    </p>
                    <p className="text-xs text-amber-900">{momoBatch.mtnRows.length} guard(s)</p>
                  </div>
                  <button
                    type="button"
                    disabled={momoBatch.mtnRows.length === 0}
                    onClick={() =>
                      exportMobileMoneyCsv(
                        momoBatch.mtnCsv,
                        `Zamu_MTN_MoMo_${(momoBatch.monthKey || "batch").replace(/\s+/g, "_")}.csv`,
                      )
                    }
                    className="min-h-[48px] rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-40"
                  >
                    Export MTN CSV
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-red-200 bg-red-50 p-4">
                  <div>
                    <p className="text-xs font-bold uppercase text-red-800">Airtel Money Batch</p>
                    <p className="text-xl font-black text-navy-950">
                      {momoBatch.airtelTotalUgx.toLocaleString()} UGX
                    </p>
                    <p className="text-xs text-red-900">{momoBatch.airtelRows.length} guard(s)</p>
                  </div>
                  <button
                    type="button"
                    disabled={momoBatch.airtelRows.length === 0}
                    onClick={() =>
                      exportMobileMoneyCsv(
                        momoBatch.airtelCsv,
                        `Zamu_Airtel_Money_${(momoBatch.monthKey || "batch").replace(/\s+/g, "_")}.csv`,
                      )
                    }
                    className="min-h-[48px] rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-40"
                  >
                    Export Airtel CSV
                  </button>
                </div>
              </div>

              {momoBatch.flaggedGuards.length > 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3">
                  <p className="text-xs font-bold text-amber-900">
                    {momoBatch.flaggedGuards.length} guard(s) missing or invalid Mobile Money number:
                  </p>
                  <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
                    {momoBatch.flaggedGuards.map((fg) => (
                      <li key={fg.guardId}>
                        {fg.beneficiaryName} ({fg.forceNumber || "No Force #"}) — {fg.amountUgx.toLocaleString()} UGX ({fg.reason})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <SiteProfitabilityCard sites={sites} rosters={rosters} />
        </div>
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
                // Block export if restricted/suspended (already handled above, but guard here)
                if (isSubscriptionRestricted || isSubscriptionSuspended) {
                  alert("Subscription Restricted/Suspended — PDF/CSV exports are blocked until balance is settled.");
                  return;
                }
                const csv = `Metric,Value\nTotal Active Guards,${licencePack.totalGuards}\nNIN Vetted,${licencePack.vettedCount}\nNSSF Compliant,${licencePack.nssfCount}\nFully Compliant,${licencePack.fullyCompliantCount}\nActive Sites,${licencePack.activeSites}\nFirearm Movements (30d),${licencePack.firearmMovementCount}\nCompliance Status,${licencePack.complianceStatus}`;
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
                  } catch (err) {
                    console.warn("Native CSV share failed, falling back", err);
                  }
                }
                a.download = fileName;
                a.click();
              }}
              className="bg-emerald-700 text-white text-xs font-bold py-2 px-4 rounded-xl hover:bg-emerald-800"
            >
              Export Inspection CSV
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">NIN Vetted</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.vettedCount} / {licencePack.totalGuards}</p>
              <p className="text-xs text-emerald-600 font-semibold">{licencePack.vettedPercentage}% Verified</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">NSSF Compliance</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.nssfCount} / {licencePack.totalGuards}</p>
              <p className="text-xs text-slate-500">Active contributions verified</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">Fully Compliant</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.fullyCompliantCount} / {licencePack.totalGuards}</p>
              <p className="text-xs text-slate-500">NIN, NSSF, training &amp; vetting</p>
            </div>
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
              <p className="text-xs font-bold text-slate-500 uppercase">Firearm Movements (30d)</p>
              <p className="text-2xl font-black text-navy-950">{licencePack.firearmMovementCount}</p>
              <p className="text-xs text-slate-500">Issued in the last 30 days</p>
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

      <BackupRestorePanel compact />
    </div>
  );
}
