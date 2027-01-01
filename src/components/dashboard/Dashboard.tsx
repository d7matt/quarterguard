import { formatKampalaDate } from "../../lib/time";
import { determineShiftType } from "../../lib/roster";
import { WelfareAlertsCard } from "./WelfareAlertsCard";
import { findEmptyPostsForRescue } from "../../lib/rescue";
import { useEffect, useMemo, useState } from "react";
import { listSites, listLogs, listGuards, listArmouryLogs, listIncidents, listRosterAssignments, listClientContracts, listClientInvoices, listCompanySubscriptions, getDatabase } from "../../storage/dataService";
import { exportAskariSetup, serializeAskariSetup } from "../../lib/enrolment";
import { shareOrDownloadText } from "../../lib/exportImport";
import { listExtraGuardRequests, updateExtraGuardRequestStatus } from "../../storage/repositories/extraGuards";
import type { Site, CheckInLog, Guard, StructuredIncident, ArmouryLog, RosterAssignment, ClientContract, ClientInvoice, CompanySubscription, ExtraGuardRequest, PlatformAnnouncement } from "../../types/domain";
import type { TabId } from "../../brand";
import { getAuthContext, isSupabaseAuthenticated, isDemoSandboxActivated, signOutUser } from "../../lib/auth";
import { getSyncStatus, syncAll } from "../../storage/cloudSync";
import { supabase, isCloudConfigured } from "../../lib/supabase";
import { isUserCcOnAlert } from "../../lib/whatsapp";
import { canAccessHqConsole } from "../../lib/hq";
import { MoneyAtRiskCard } from "./MoneyAtRiskCard";
import { RiskRadarCard } from "./RiskRadarCard";

type ModuleCard = {
  title: string;
  subtitle: string;
  badge: string;
  badgeClass: string;
  tab: TabId;
  icon: string;
};

type DashboardProps = { onNavigate: (tab: TabId) => void; subState?: string; unpaidBalance?: number };

export function Dashboard({ onNavigate, subState, unpaidBalance }: DashboardProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [incidents, setIncidents] = useState<StructuredIncident[]>([]);
  const [armoury, setArmoury] = useState<ArmouryLog[]>([]);
  const [rosters, setRosters] = useState<RosterAssignment[]>([]);
  const [contracts, setContracts] = useState<ClientContract[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoice[]>([]);
  const [subscriptions, setSubscriptions] = useState<CompanySubscription[]>([]);
  const [extraGuardRequests, setExtraGuardRequests] = useState<ExtraGuardRequest[]>([]);
  const [announcements, setAnnouncements] = useState<PlatformAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [signOutBlockedCount, setSignOutBlockedCount] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [unsentCount, setUnsentCount] = useState(0);
  const [lastSyncAtUtc, setLastSyncAtUtc] = useState<string | null>(null);
  const ACK_SOS_STORAGE_KEY = "zamu_acknowledged_sos_ids";
  const [acknowledgedSosIds, setAcknowledgedSosIds] = useState<Record<string, boolean>>(() => {
    try {
      if (typeof localStorage === "undefined") return {};
      const raw = localStorage.getItem(ACK_SOS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  const acknowledgeSos = (eventId: string) => {
    setAcknowledgedSosIds((prev) => {
      const next = { ...prev, [eventId]: true };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(ACK_SOS_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  const refreshDashboard = async () => {
    const [s, l, g, i, a, r, c, inv, sub, egr] = await Promise.all([
      listSites(),
      listLogs(),
      listGuards(),
      listIncidents(),
      listArmouryLogs(),
      listRosterAssignments(),
      listClientContracts(),
      listClientInvoices(),
      listCompanySubscriptions(),
      listExtraGuardRequests(),
    ]);
    setSites(s);
    setLogs(l);
    setGuards(g);
    setIncidents(i);
    setArmoury(a);
    setRosters(r);
    setContracts(c);
    setInvoices(inv);
    setSubscriptions(sub);
    setExtraGuardRequests(egr);
    setLoading(false);

    void getSyncStatus()
      .then((status) => {
        setUnsentCount(status.queued);
        setLastSyncAtUtc(status.lastSyncAtUtc);
      })
      .catch(() => {});

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated()) {
      void (async () => {
        try {
          const { data: annData, error: annErr } = await supabase!
            .from("platform_announcements")
            .select("*")
            .order("created_at_utc", { ascending: false })
            .limit(5);
          if (!annErr && Array.isArray(annData)) {
            setAnnouncements(
              annData
                .map((a: any) => ({
                  id: String(a.id),
                  title: String(a.title ?? ""),
                  message: String(a.message ?? ""),
                  active: Boolean(a.active ?? a.is_active ?? false),
                  createdAtUtc: String(a.created_at ?? new Date().toISOString()),
                }))
                .filter((a) => a.active),
            );
          }
        } catch {
          // Non-fatal: announcements table may not exist or device may be offline.
        }
      })();
    }
  };

  const refreshDashboardSilent = async () => {
    // Minimal silent refresh: only update unsent count and last sync time
    // without re-fetching all dashboard data, preventing scroll jump on home screen.
    void getSyncStatus()
      .then((status) => {
        setUnsentCount(status.queued);
        setLastSyncAtUtc(status.lastSyncAtUtc);
      })
      .catch(() => {});
  };

  useEffect(() => {
    setLoading(true);
    void refreshDashboard();
    // Poll/sync every 20 seconds while active on the Command Hub so incoming SOS alerts appear automatically.
    // silent: true ensures state updates in-place without toggling loading spinner or unmounting/remounting the dashboard DOM tree,
    // preventing the home dashboard from jumping back to top during background polling.
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (isSupabaseAuthenticated() && isCloudConfigured() && navigator.onLine !== false) {
        void syncAll({ silent: true })
          .catch(() => {})
          .finally(() => {
            void refreshDashboardSilent();
          });
      } else {
        void refreshDashboard();
      }
    }, 20_000);
    return () => window.clearInterval(interval);
  }, []);

  const auth = getAuthContext();
  const isDirector = auth?.membership?.role === 'DIRECTOR';
  const showHqConsoleButton = canAccessHqConsole(auth);
  const isRiskRadarRole =
    auth?.membership?.role === 'DIRECTOR' ||
    auth?.membership?.role === 'REGIONAL_MANAGER' ||
    auth?.membership?.role === 'MANAGER';
  const isGuardOrClient = auth?.membership?.role === 'GUARD' || auth?.membership?.role === 'CLIENT';

  // --- Subscription state banner logic ---
  const showGraceBanner = (): boolean => {
    if (isGuardOrClient) return false;
    if (subState === 'GRACE_PERIOD') return true;
    if (subState === 'ACTIVE' || subState === 'RESTRICTED' || subState === 'SUSPENDED') return false;
    return false;
  };

  const showRestrictedBanner = (): boolean => {
    if (isGuardOrClient) return false;
    if (subState === 'RESTRICTED') return true;
    if (subState === 'SUSPENDED') return true;
    return false;
  };
  // --------------------------------

  const todayStr = formatKampalaDate();
  const activeShift = determineShiftType(new Date());

  const activeSites = sites.filter((s) => s.active);
  const shiftRosters = rosters.filter((r) => r.shiftDate === todayStr && r.shiftType === activeShift);
  const coveredCount = activeSites.filter((site) =>
    shiftRosters.some((r) => r.siteId === site.id && (r.status === 'CLOCKED_IN' || r.status === 'REPLACED'))
  ).length;
  
  const postsCovered = `${coveredCount}/${activeSites.length || 0}`;
  const activeAlerts = logs.filter((l) => l.status === "INCIDENT").length;
  const weaponsOut = armoury.filter((a) => a.status === "ISSUED" || a.status === "OVERDUE").length;


  const incompleteVetting = guards.filter(
    (g) => !g.nin || !g.nssfNumber || g.policeVettingStatus !== "VERIFIED"
  ).length;

  const recent = [...logs].sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc)).slice(0, 3);

  const totalSites = activeSites.length;
  const rosterAllCovered = coveredCount === totalSites && totalSites > 0;
  const rosterPending = totalSites - coveredCount;
  const rosterBadge = rosterAllCovered
    ? "All Covered"
    : coveredCount === 0 && totalSites > 0
      ? `${totalSites} Pending`
      : `${rosterPending} Pending`;
  const rosterBadgeClass = rosterAllCovered
    ? "bg-emerald-50 text-emerald-900"
    : "bg-amber-50 text-amber-900";

  // Silent sites: active sites with no check-in in the last 6 hours.
  const SILENT_THRESHOLD_MS = 6 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const latestBySite = new Map<string, number>();
  for (const l of logs) {
    const t = new Date(l.timestampUtc).getTime();
    const prev = latestBySite.get(l.siteId);
    if (prev === undefined || t > prev) latestBySite.set(l.siteId, t);
  }
  const silentSites = activeSites.filter((site) => {
    const last = latestBySite.get(site.id);
    if (last === null || last === undefined) return true; // never checked in
    return nowMs - last > SILENT_THRESHOLD_MS;
  });
  const silentCount = silentSites.length;

  // Empty Post Rescue: find uncovered posts needing standby (same logic as EmptyPostRescueCard)
  const emptyPostRescueItems = useMemo(
    () => findEmptyPostsForRescue(sites, rosters, logs, guards, new Date(), { preview: false }),
    [sites, rosters, logs, guards],
  );
  const emptyPostCount = emptyPostRescueItems.length;
  const emptyPostSiteNames = emptyPostRescueItems.map((item) => item.site.name);

  const modules: ModuleCard[] = [
    { title: "Zamu — Parade Roster", subtitle: "Parade board & attendance", badge: rosterBadge, badgeClass: rosterBadgeClass, tab: "roster", icon: "roster" },
    { title: "Zamu — Sites & Gate QRs", subtitle: "Sites, QR codes", badge: `${activeSites.length} active`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "sites-qr", icon: "sites" },
    { title: "Patrol Check-In & Handover", subtitle: "QR scan / PIN", badge: "QR Scan / PIN", badgeClass: "bg-emerald-50 text-emerald-900", tab: "checkin", icon: "checkin" },
    { title: "Incidents", subtitle: "Reports & exceptions", badge: `${incidents.length} open`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "incidents", icon: "incidents" },
    { title: "Rapid Response", subtitle: "Alarm & SOS SLA", badge: "Live SLA", badgeClass: "bg-rose-50 text-rose-800", tab: "rapid-response", icon: "ops" },
    { title: "K9 Dog Registry", subtitle: "Vet clearance & feed", badge: "K9 Units", badgeClass: "bg-amber-50 text-amber-900", tab: "k9-registry", icon: "shield" },
    { title: "People & Kit", subtitle: "Staff & vetting", badge: `${incompleteVetting} incomplete`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "people", icon: "people" },
    { title: "Armoury", subtitle: "Weapons ledger", badge: `${weaponsOut} issued`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "armoury" as TabId, icon: "armoury" },
  ];

  if (loading) return <div className="p-4">Loading dashboard…</div>;

  return (
    <div className="space-y-4">
      {showHqConsoleButton && (
        <button
          type="button"
          onClick={() => onNavigate("hq-console")}
          className="w-full rounded-2xl bg-navy-950 p-4 text-left text-white shadow-sm border border-emerald-600/40 hover:bg-navy-900 transition-colors flex items-center justify-between gap-2 min-h-[48px]"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
              Platform Super Admin
            </p>
            <p className="text-base font-bold">QuarterGuard HQ Console</p>
            <p className="text-xs text-slate-200">
              Manage PSOs, onboarding, billing &amp; kill-switch
            </p>
          </div>
          <span className="shrink-0 rounded-xl bg-emerald-600/30 px-3 py-2 text-xs font-bold text-emerald-200 border border-emerald-400/40">
            Launch →
          </span>
        </button>
      )}
      {!isGuardOrClient && announcements.length > 0 && (
        <div className="space-y-2">
          {announcements.map((a) => (
            <div
              key={a.id}
              className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-navy-950 shadow-sm"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Platform Announcement
              </p>
              <p className="text-sm font-bold">{a.title}</p>
              <p className="text-sm text-slate-700 mt-0.5">{a.message}</p>
            </div>
          ))}
        </div>
      )}
      {isDirector && (() => {
        const plan = subscriptions[0]?.planName?.trim() || "Pilot Mode";
        const status = subscriptions[0]?.status?.trim() || "";
        const subHeading =
          status && status.toLowerCase() !== plan.toLowerCase()
            ? `${plan} — ${status}`
            : plan;
        return (
          <div className="bg-navy-950 text-white px-4 py-3 rounded-2xl flex flex-wrap justify-between items-center gap-2 shadow-sm border-l-4 border-emerald-600">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Zamu Subscription
              </p>
              <p className="text-sm font-bold">{subHeading}</p>
              {subscriptions[0]?.expiryDate && (
                <p className="text-xs text-slate-200">
                  Valid until {subscriptions[0].expiryDate}
                </p>
              )}
            </div>
            {unsentCount > 0 ? (
              <span className="shrink-0 text-xs font-bold bg-amber-500/20 text-amber-200 px-3 py-1 rounded-full border border-amber-400/40">
                {unsentCount} unsent
              </span>
            ) : !lastSyncAtUtc || (typeof navigator !== "undefined" && navigator.onLine === false) ? (
              <span className="shrink-0 text-xs font-bold bg-slate-700/60 text-slate-200 px-3 py-1 rounded-full border border-slate-500/40">
                Offline — Not yet synced
              </span>
            ) : (
              <span className="shrink-0 text-xs font-bold bg-emerald-600/30 text-emerald-200 px-3 py-1 rounded-full border border-emerald-400/40">
                ✓ SYNCED
              </span>
            )}
          </div>
        );
      })()}
      {showGraceBanner() && (
        <div className="bg-amber-100 text-amber-900 p-4 rounded-xl border border-amber-300 mb-4 shadow-lg">
          <p className="text-sm font-semibold text-amber-800 uppercase tracking-wide">Grace Period Active</p>
          <p className="text-base text-amber-700 mb-2">
            Your subscription has expired. You have {Math.max(0, 7 - (subState === 'GRACE_PERIOD' ? 0 : 0))} days remaining to renew.
          </p>
          <p className="text-xs text-amber-600">
            Pay unpaid balance ({(unpaidBalance ?? 0).toLocaleString()} UGX) via MTN MoMo or Bank transfer to restore full access.
          </p>
        </div>
      )}
      {showRestrictedBanner() && (
        <div className="bg-amber-100 text-amber-900 p-4 rounded-xl border border-amber-300 mb-4 shadow-lg">
          <p className="text-sm font-semibold text-amber-800 uppercase tracking-wide">Subscription Restricted</p>
          <p className="text-base text-amber-700 mb-2">
            Your subscription is restricted ({subState}). Balance due: {(unpaidBalance ?? 0).toLocaleString()} UGX. Please settle invoice.
          </p>
          <p className="text-xs text-amber-600">
            Payment instructions: MTN MoMo / Bank transfer. Contact support if issues persist.
          </p>
        </div>
      )}
      <WelfareAlertsCard />
      {(() => {
        const activeSosAlerts = logs
          .filter((l) => (l.kind === "SOS" || l.status === "EMERGENCY_SOS") && !acknowledgedSosIds[l.id])
          .sort((a, b) => (b.timestampUtc || "").localeCompare(a.timestampUtc || ""))
          .slice(0, 5);
        if (activeSosAlerts.length === 0) return null;
        return (
          <div className="space-y-2.5" role="alert" aria-live="assertive">
            {activeSosAlerts.map((sos) => {
              const siteName = sites.find((s) => s.id === sos.siteId)?.name ?? "Unknown Site";
              const guardName = guards.find((g) => g.id === sos.guardId)?.name ?? sos.guardId;
              return (
                <div
                  key={sos.id}
                  className="rounded-2xl border-2 border-red-700 bg-red-600 text-white p-4 shadow-lg space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-wider text-red-100">
                        🚨 EMERGENCY SOS PANIC ALERT
                      </p>
                      <p className="text-base font-black truncate">{siteName}</p>
                      <p className="text-xs font-semibold text-red-50">
                        Guard: {guardName} · {new Date(sos.timestampUtc).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      acknowledgeSos(sos.id);
                      onNavigate("rapid-response");
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-white text-red-700 font-black text-xs sm:text-sm hover:bg-red-50 transition"
                  >
                    Acknowledge &amp; Dispatch Response
                  </button>
                </div>
              );
            })}

          </div>
        );
      })()}

      {/* Compact Empty Post Rescue Summary Card */}
      {emptyPostCount > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-rose-700">18:15 EMPTY POST RESCUE</p>
              <p className="text-base font-bold text-rose-950">
                {emptyPostCount} Uncovered Post{emptyPostCount === 1 ? "" : "s"} Need Standby
              </p>
              <p className="text-xs text-rose-700 mt-0.5 truncate">
                {emptyPostCount === 1
                  ? emptyPostSiteNames[0]
                  : emptyPostCount === 2
                  ? emptyPostSiteNames.join(", ")
                  : (emptyPostSiteNames.slice(0, 2).join(", ") + " + " + (emptyPostCount - 2) + " more")}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-rose-100 text-rose-800 px-2.5 py-1 text-[11px] font-bold">
              {emptyPostCount} UNMANNED
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("empty-post-rescue")}
            className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 px-4 transition-colors min-h-[44px]"
          >
            Review &amp; Assign Standby ({emptyPostCount})
          </button>
        </div>
      )}
      { (auth?.membership?.role === 'DIRECTOR' || auth?.membership?.role === 'REGIONAL_MANAGER') && (
        <MoneyAtRiskCard 
          rosters={rosters} 
          contracts={contracts} 
          invoices={invoices} 
        />
      )}
      {isRiskRadarRole && (
        <RiskRadarCard
          incidents={incidents}
          logs={logs}
          sites={sites}
          guards={guards}
          onAcknowledgeSos={() => onNavigate("rapid-response")}
        />
      )}

      {/* Pulse bar */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs font-medium text-slate-600 leading-tight">Posts Covered</p>
          <p className="text-xl font-bold text-navy-950">{postsCovered}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs font-medium text-slate-600 leading-tight">Empty Posts</p>
          <p className={`text-xl font-bold ${rosterPending > 0 ? "text-amber-700" : "text-emerald-700"}`}>{rosterPending}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs font-medium text-slate-600 leading-tight">Active Alerts</p>
          <p className={`text-xl font-bold ${activeAlerts > 0 ? "text-red-700" : "text-slate-600"}`}>{activeAlerts}</p>
        </div>
      </div>

      {/* Silent sites flag: > 6 hours without a check-in */}
      {totalSites > 0 && (
        <div className={`rounded-2xl border p-3 flex flex-col gap-1 ${
          silentCount > 0 ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200"
        }`}>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Silent Sites</p>
              <p className={`text-lg font-bold ${silentCount > 0 ? "text-amber-800" : "text-emerald-800"}`}>
                {silentCount} of {totalSites}
              </p>
            </div>
          </div>
          <p className="text-sm text-slate-600">
            {silentCount > 0
              ? `${silentSites.map((s) => s.name).join(", ")} no check-in in 6+ hours`
              : "All active sites checked in within 6 hours"}
          </p>
        </div>
      )}

      {/* Module grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {modules.map((m) => (
          <button
            key={m.tab}
            onClick={() => onNavigate(m.tab)}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left hover:bg-slate-50"
          >
            <div>
              <p className="text-sm font-semibold text-navy-950">{m.title}</p>
              <p className="text-xs text-slate-600">{m.subtitle}</p>
            </div>
            <span className={`mt-auto inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${m.badgeClass}`}>
              {m.badge}
            </span>
          </button>
        ))}
      </div>

      {/* Recent activity */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-navy-950">Extra Guard Requests</p>
        {extraGuardRequests.filter(req => req.status === 'PENDING').length === 0 ? (
          <p className="text-sm text-slate-500 mt-2">No pending requests.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {extraGuardRequests.filter(req => req.status === 'PENDING').map((req) => {
              const site = sites.find((s) => s.id === req.siteId);
              return (
                <li key={req.id} className="text-sm flex items-center justify-between border-b border-slate-100 pb-1">
                  <span>{site?.name || "Unknown"} • {req.specialization} x{req.numGuards}</span>
                  <button 
                    onClick={async () => {
                      await updateExtraGuardRequestStatus(req.id, 'APPROVED');
                      const egr = await listExtraGuardRequests();
                      setExtraGuardRequests(egr);
                    }}
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Approve
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Recent activity */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-navy-950">Recent Activity</p>
        {recent.length === 0 ? (
          <p className="text-sm text-slate-500 mt-2">No logs yet.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {recent.map((l) => {
              const site = sites.find((s) => s.id === l.siteId);
              const cc = isUserCcOnAlert(
                auth?.membership?.role,
                auth?.membership?.zoneId,
                auth?.membership?.regionId,
                site,
              );
              return (
                <li key={l.id} className="text-sm flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="truncate">{site?.name || "Unknown"} • {l.status}</span>
                    {cc.isCc && (
                      <span className="shrink-0 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {cc.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-slate-500 shrink-0">{new Date(l.timestampUtc).toLocaleTimeString()}</span>
                </li>
              );
            })}
          </ul>
        )}
        <button onClick={() => onNavigate("reports")} className="mt-2 inline-block text-xs font-semibold text-emerald-700">View All in Reports</button>
      </div>

      {/* Sign Out moved out of top AppShell header so brand title fits cleanly on 360px screens */}
      {signOutBlockedCount !== null && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-amber-950"
        >
          <p className="text-sm font-bold">
            Cannot sign out: {signOutBlockedCount} records not yet sent. Export backup or sync first
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const db = await getDatabase();
                  const companyId = auth?.membership?.companyId ?? "local";
                  const setup = exportAskariSetup("AskariPulse Backup", companyId, sites, guards);
                  const fullBackup = {
                    ...setup,
                    setupJson: JSON.parse(serializeAskariSetup(setup)),
                    logs,
                    incidents,
                    rosterAssignments: rosters,
                    armouryLogs: armoury,
                    payStatements: await db.payStatements.toArray(),
                    leaveRequests: await db.leaveRequests.toArray(),
                    occurrenceBookEntries: await db.occurrenceBookEntries.toArray(),
                    facilityChecks: await db.facilityChecks.toArray(),
                    rapidResponseDispatches: await db.rapidResponseDispatches.toArray(),
                    k9Units: await db.k9Units.toArray(),
                    visitorLogs: await db.visitorLogs.toArray(),
                  };
                  const fileName = `zamu-backup-${new Date().toISOString().slice(0, 10)}.json`;
                  await shareOrDownloadText(fileName, JSON.stringify(fullBackup, null, 2), "application/json", "Export Backup JSON");
                  setBackupNotice("Local backup JSON exported.");
                } catch {
                  setBackupNotice("Could not export backup JSON.");
                }
              }}
              className="rounded-xl bg-amber-700 px-3 py-2 text-xs font-bold text-white min-h-[48px]"
            >
              Export Local Backup JSON
            </button>
            <button
              type="button"
              onClick={async () => {
                setSigningOut(true);
                setBackupNotice(null);
                const res = await signOutUser();
                setSigningOut(false);
                if (!res.ok) {
                  setSignOutBlockedCount(res.unsentCount ?? 0);
                } else {
                  setSignOutBlockedCount(null);
                }
              }}
              className="rounded-xl border border-amber-400 bg-white px-3 py-2 text-xs font-semibold text-amber-900 min-h-[48px]"
            >
              Retry Sync &amp; Sign Out
            </button>
          </div>
          {backupNotice && <p className="text-xs font-semibold text-emerald-800">{backupNotice}</p>}
        </div>
      )}
      {(isSupabaseAuthenticated() || isDemoSandboxActivated()) && (
        <button
          type="button"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true);
            setBackupNotice(null);
            const res = await signOutUser();
            setSigningOut(false);
            if (!res.ok) {
              setSignOutBlockedCount(res.unsentCount ?? 0);
            } else {
              setSignOutBlockedCount(null);
            }
          }}
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[48px] disabled:opacity-60"
        >
          {signingOut ? "Syncing before Sign Out…" : "Sign Out"}
        </button>
      )}
    </div>
  );
}