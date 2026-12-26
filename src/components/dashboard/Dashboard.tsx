import { useEffect, useState } from "react";
import { listSites, listLogs, listGuards, listArmouryLogs, listIncidents } from "../../storage/dataService";
import type { Site, CheckInLog, Guard, StructuredIncident, ArmouryLog } from "../../types/domain";
import type { TabId } from "../../brand";
import { PILOT_HIDE_ARMOURY } from "../../brand";
import { ScreenHeader } from "../ScreenHeader";

type ModuleCard = {
  title: string;
  subtitle: string;
  badge: string;
  badgeClass: string;
  tab: TabId;
  icon: string;
};

type DashboardProps = { onNavigate: (tab: TabId) => void };

export function Dashboard({ onNavigate }: DashboardProps) {
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<CheckInLog[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [incidents, setIncidents] = useState<StructuredIncident[]>([]);
  const [armoury, setArmoury] = useState<ArmouryLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [s, l, g, i, a] = await Promise.all([
        listSites(),
        listLogs(),
        listGuards(),
        listIncidents(),
        listArmouryLogs(),
      ]);
      setSites(s);
      setLogs(l);
      setGuards(g);
      setIncidents(i);
      setArmoury(a);
      setLoading(false);
    })();
  }, []);

  const activeSites = sites.filter((s) => s.active);
  const covered = activeSites.filter((site) =>
    logs.some((l) => l.siteId === site.id)
  ).length;
  const postsCovered = `${covered}/${activeSites.length || 0}`;
  const activeAlerts = logs.filter((l) => l.status === "INCIDENT").length;
  const weaponsOut = armoury.filter((a) => a.status === "ISSUED" || a.status === "OVERDUE").length;


  const incompleteVetting = guards.filter(
    (g) => !g.nin || !g.nssfNumber || g.policeVettingStatus !== "VERIFIED"
  ).length;

  const recent = [...logs].sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc)).slice(0, 3);

  const totalSites = activeSites.length;
  const coveredCount = covered;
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

  const modules: ModuleCard[] = [
    { title: "Zamu — Parade Roster", subtitle: "Parade board & attendance", badge: rosterBadge, badgeClass: rosterBadgeClass, tab: "roster", icon: "roster" },
    { title: "Zamu — Sites & Gate QRs", subtitle: "Sites, QR codes", badge: `${activeSites.length} active`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "sites-qr", icon: "sites" },
    { title: "Patrol Check-In & Handover", subtitle: "QR scan / PIN", badge: "QR Scan / PIN", badgeClass: "bg-emerald-50 text-emerald-900", tab: "checkin", icon: "checkin" },
    { title: "Incidents", subtitle: "Reports & exceptions", badge: `${incidents.length} open`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "incidents", icon: "incidents" },
    { title: "People & Kit", subtitle: "Staff & vetting", badge: `${incompleteVetting} incomplete`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "people", icon: "people" },
    ...(PILOT_HIDE_ARMOURY ? [] : [{ title: "Armoury", subtitle: "Weapons ledger", badge: `${weaponsOut} issued`, badgeClass: "bg-emerald-50 text-emerald-900", tab: "armoury" as TabId, icon: "armoury" }]),
  ];

  if (loading) return <div className="p-4">Loading dashboard…</div>;

  return (
    <div className="space-y-4">
      <ScreenHeader title="Command Hub" description="QuarterGuard operations overview." />
      
      {/* Pulse bar */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs text-slate-600">Posts Covered</p>
          <p className="text-xl font-bold text-navy-950">{postsCovered}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs text-slate-600">Active Alerts</p>
          <p className={`text-xl font-bold ${activeAlerts > 0 ? "text-red-700" : "text-slate-600"}`}>{activeAlerts}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-xs text-slate-600">Weapons Out</p>
          <p className={`text-xl font-bold ${weaponsOut > 0 ? "text-amber-700" : "text-slate-600"}`}>{weaponsOut}</p>
        </div>
      </div>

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
        <p className="text-sm font-semibold text-navy-950">Recent Activity</p>
        {recent.length === 0 ? (
          <p className="text-sm text-slate-500 mt-2">No logs yet.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {recent.map((l) => {
              const site = sites.find((s) => s.id === l.siteId);
              return (
                <li key={l.id} className="text-sm flex items-center justify-between border-b border-slate-100 pb-1">
                  <span>{site?.name || "Unknown"} • {l.status}</span>
                  <span className="text-xs text-slate-500">{new Date(l.timestampUtc).toLocaleTimeString()}</span>
                </li>
              );
            })}
          </ul>
        )}
        <button onClick={() => onNavigate("reports")} className="mt-2 inline-block text-xs font-semibold text-emerald-700">View All in Reports</button>
      </div>
    </div>
  );
}