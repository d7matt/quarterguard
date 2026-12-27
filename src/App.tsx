import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/LoadingState";
import { ScreenHeader } from "./components/ScreenHeader";
import { brand, type TabId } from "./brand";
import { SiteList } from "./components/sites/SiteList";
import { Dashboard } from "./components/dashboard/Dashboard";
import { PatrolCheckIn } from "./components/checkin/PatrolCheckIn";
import { MorningReport } from "./components/report/MorningReport";
import { SiteForm } from "./components/sites/SiteForm";
import { QrView } from "./components/sites/QrView";
import { DeviceSync } from "./components/sync/DeviceSync";
import { DataUtilities } from "./components/sites/DataUtilities";
import { DeploymentRoster } from "./components/roster/DeploymentRoster";
import { IncidentReportForm } from "./components/checkin/IncidentReportForm";
import { ClientReportView } from "./components/reports/ClientReportView";
import { PeopleManager } from "./components/people/PeopleManager";
import { ArmouryLedger } from "./components/armoury/ArmouryLedger";
import { VisitorGateLog } from "./components/gate/VisitorGateLog";
import { CommandCenterDrawer } from "./components/common/CommandCenterDrawer";
import type { Site } from "./types/domain";
import { seedDemoData, listSites } from "./storage/dataService";

function PeoplePage() {
  return <PeopleManager />;
}

function ArmouryPage() {
  return <ArmouryLedger />;
}

type SitesView = "list" | "form" | "qr" | "sync";

function SitesPage({ initialView, onNavigate }: { initialView?: SitesView; onNavigate: (tab: TabId) => void }) {
  void onNavigate;
  const [view, setView] = useState<SitesView>(initialView ?? "list");
  const [selectedSite, setSelectedSite] = useState<Site | undefined>(undefined);
  const [, setRefreshKey] = useState(0);

  const handleRefresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    setView(initialView ?? "list");
  }, [initialView]);

  return (
    <>
      <ScreenHeader
        title="Zamu"
        description="Rosters, Attendance, Relief & Patrols."
      />

      {view === "list" && (
        <>
          <SiteList
            onSelectSite={(site) => {
              setSelectedSite(site);
              setView("qr");
            }}
            onEditSite={(site) => {
              setSelectedSite(site);
              setView("form");
            }}
            onAddSite={() => {
              setSelectedSite(undefined);
              setView("form");
            }}
          />
          <DataUtilities onRefresh={handleRefresh} />
        </>
      )}

      {view === "form" && (
        <SiteForm
          site={selectedSite}
          onSave={() => {
            setView("list");
            handleRefresh();
          }}
          onCancel={() => setView("list")}
        />
      )}

      {view === "qr" && selectedSite && (
        <QrView
          site={selectedSite}
          onBack={() => setView("list")}
          onUpdate={(updated) => setSelectedSite(updated)}
        />
      )}

      {view === "sync" && (
        <div className="space-y-4">
          <button onClick={() => setView("list")} className="text-sm font-medium text-slate-600 hover:text-navy-950">&larr; Back to Sites</button>
          <DeviceSync />
        </div>
      )}

      {view === "list" && (
        <div className="flex justify-end">
          <button onClick={() => setView("sync")} className="rounded-2xl bg-indigo-600 text-white px-4 py-2 text-sm font-semibold">Device Sync & Enrolment</button>
        </div>
      )}
    </>
  );
}

import { getAuthContext } from "./lib/auth";
import { ClientPortal } from "./components/client/ClientPortal";
import { GuardPortal } from "./components/guard/GuardPortal";

function CheckInPage() {

  return <PatrolCheckIn />;
}

function RosterPage() {
  return <DeploymentRoster />;
}

function IncidentsPage() {
  const [sites, setSites] = useState<Site[]>([]);
  useEffect(() => {
    listSites().then(setSites);
  }, []);

  return (
    <div className="space-y-8">
      <ScreenHeader
        title="Incidents"
        description="Reports & Client Summaries."
      />
      <IncidentReportForm sites={sites} onSaved={() => window.location.reload()} />
      <ClientReportView />
    </div>
  );
}

function ReportPage() {
  return (
    <>
      <ScreenHeader
        title="Reports & Accounts"
        description="Director Brief, Client PDF & Invoice Proof."
      />
      <MorningReport />
    </>
  );
}

const PAGES: Record<TabId, React.ComponentType<{ onNavigate: (tab: TabId) => void }>> = {
  dashboard: Dashboard,
  "sites-qr": SitesPage,
  roster: RosterPage,
  people: PeoplePage,
  armoury: ArmouryPage,
  incidents: IncidentsPage,
  checkin: CheckInPage,
  reports: ReportPage,
  "gate-log": VisitorGateLog,
  command: Dashboard,
};

export default function App() {
  const auth = getAuthContext();
  const role = auth?.membership?.role;

  const [activeTab, setActiveTab] = useState<TabId>(role === 'CLIENT' ? 'incidents' : "dashboard");
  const [showCommandDrawer, setShowCommandDrawer] = useState(false);

  const handleNavigate = useCallback((tab: TabId) => {
    if (tab === "command") {
      setShowCommandDrawer(true);
      return;
    }
    setActiveTab(tab);
  }, []);

  const Page = PAGES[activeTab] || PAGES["dashboard"];

  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    async function initApp() {
      try {
        await seedDemoData();
      } catch (err) {
        console.error("Failed to seed demo data:", err);
      } finally {
        setIsReady(true);
      }
    }
    initApp();
  }, []);

  // Never render the internal Command Hub / Dashboard while auth/membership is
  // loading, and never for CLIENT or GUARD roles. Show a neutral loading
  // spinner until membership resolves, then route directly to the correct
  // role portal (ClientPortal / GuardPortal).
  if (!isReady || !auth || !auth.membership) {
    return (
      <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
        <LoadingState label="Opening your local records" />
      </AppShell>
    );
  }

  if (role === 'CLIENT') {
    return (
      <AppShell activeTab="incidents" onNavigate={() => {}} hideNav>
        <ClientPortal clientId={auth?.membership?.clientId || "c-ntinda"} />
      </AppShell>
    );
  }

  if (role === 'GUARD') {
    return (
      <AppShell activeTab="checkin" onNavigate={() => {}} hideNav>
        <div className="max-w-2xl mx-auto p-4">
          <GuardPortal onExit={() => {}} />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
      <div className="space-y-4">
        <Page onNavigate={handleNavigate} />
        <p className="text-center text-xs text-slate-500">
          {brand.name} {brand.version} · {brand.module.name}
        </p>
      </div>
      <CommandCenterDrawer open={showCommandDrawer} onClose={() => setShowCommandDrawer(false)} onNavigate={handleNavigate} />
    </AppShell>
  );
}