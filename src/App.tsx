import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/LoadingState";
import { type TabId } from "./brand";
import { ClientPortal } from "./components/client/ClientPortal";
import { GuardPortal } from "./components/guard/GuardPortal";
import { getAuthContext, subscribeToAuth, signOut, type AuthContext } from "./lib/auth";
import { syncAll, registerSyncTriggers } from "./storage/cloudSync";
import { CommandCenterDrawer } from "./components/common/CommandCenterDrawer";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { Dashboard } from "./components/dashboard/Dashboard";
import { getCompanySubscription, getLastVerifiedServerUtc } from "./storage/dataService";
import { evaluateSubscriptionState, type EvaluationResult } from "./lib/subscription";
import { PatrolCheckIn } from "./components/checkin/PatrolCheckIn";
import { DeploymentRoster } from "./components/roster/DeploymentRoster";
import { PeopleManager } from "./components/people/PeopleManager";
import { ArmouryLedger } from "./components/armoury/ArmouryLedger";
import { VisitorGateLog } from "./components/gate/VisitorGateLog";
import { SiteList } from "./components/sites/SiteList";
import { MorningReport } from "./components/reports/MorningReport";

export default function App() {
  const [auth, setAuth] = useState<AuthContext | null>(getAuthContext());
  const [isReady, setIsReady] = useState(false);
  const [dataVersion, setDataVersion] = useState(0); // changes when sync downloads records
  const [subResult, setSubResult] = useState<EvaluationResult | null>(null);
  const [unpaidBalance, setUnpaidBalance] = useState<number>(0);
  const role = auth?.membership?.role;

  const [activeTab, setActiveTab] = useState<TabId>(role === 'CLIENT' ? 'incidents' : "dashboard");
  const [showCommandDrawer, setShowCommandDrawer] = useState(false);

  const refreshSubscription = useCallback(async () => {
    const sub = await getCompanySubscription();
    const lastServerTime = await getLastVerifiedServerUtc();
    if (sub) {
      const result = evaluateSubscriptionState(sub, new Date().toISOString(), lastServerTime);
      setSubResult(result);
      setUnpaidBalance(sub.unpaidBalanceUgx || 0);
    }
  }, []);

  useEffect(() => {
    refreshSubscription();
  }, [refreshSubscription, auth]);

  useEffect(() => {
    return subscribeToAuth(setAuth);
  }, []);

  // Send queued records again when signal returns or the app comes back to the front.
  useEffect(() => registerSyncTriggers(() => setDataVersion((v) => v + 1)), []);

  const handleNavigate = useCallback((tab: TabId) => {
    if (tab === "command") {
      setShowCommandDrawer(true);
      return;
    }
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    if (auth?.membership) {
      ;(async () => {
        try {
          const result = await syncAll();
          if (result.pulled > 0) setDataVersion((v) => v + 1);
        } catch {
          // Non-fatal; sync will retry on next online event.
        }
      })();
    }
  }, [auth]);

  useEffect(() => {
    // Initialize isReady quickly so UI renders immediately;
    // syncAll runs in the background and never blocks the Dashboard/Portal.
    const readyTimeoutId = setTimeout(() => {
      setIsReady(true);
    }, 2000); // strict 2s timeout — never blocks on sync

    // Run syncAll in the background AFTER the UI is already visible
    // We use void syncAll() so a slow sync never blocks isReady / rendering
    void syncAll();

    return () => clearTimeout(readyTimeoutId);
  }, []);

  // Never render the internal Command Hub / Dashboard while auth/membership is
  // loading. Show a neutral loading spinner until membership resolves, then
  // route directly to the correct role portal (ClientPortal / GuardPortal).
  if (!isReady || !auth) {
    return (
      <AppShell activeTab={activeTab} onNavigate={handleNavigate} hideNav>
        <LoadingState label="Opening your local records" />
      </AppShell>
    );
  }

  const isSuspended = subResult?.state === 'SUSPENDED';

  if (isSuspended) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white p-6 text-center">
        <div className="w-20 h-20 bg-red-600 rounded-full flex items-center justify-center mb-6 animate-pulse">
          <span className="text-4xl font-bold">!</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">Account Suspended</h1>
        <p className="text-slate-400 mb-6 text-lg">Overdue Subscription Balance</p>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 w-full max-w-sm mb-8">
          <div className="text-sm text-slate-500 uppercase tracking-wider mb-1">Unpaid Balance</div>
          <div className="text-2xl font-mono font-bold text-red-400">
            {unpaidBalance.toLocaleString()} UGX
          </div>
          <div className="mt-4 pt-4 border-t border-slate-800">
            <div className="text-sm text-slate-500 mb-1">Support Contact</div>
            <div className="text-lg font-bold">QuarterGuard: +256 762 900 282</div>
          </div>
        </div>

        <button
          onClick={() => window.location.href = "tel:+256762900282"}
          className="w-full max-w-sm py-4 bg-red-600 hover:bg-red-700 rounded-xl font-bold text-lg transition-colors"
        >
          Emergency SOS Only
        </button>
      </div>
    );
  }

  if (role === "CLIENT") {
    return (
      <AppShell activeTab="incidents" onNavigate={() => {}} hideNav>
        <ClientPortal
          clientId={auth?.membership?.clientId || "c-ntinda"}
          subState={subResult?.state}
        />
      </AppShell>
    );
  }

  if (role === "GUARD") {
    return (
      <AppShell activeTab="checkin" onNavigate={() => {}} hideNav>
        <div className="max-w-2xl mx-auto p-4">
          <GuardPortal onExit={() => { void signOut(); }} />
        </div>
      </AppShell>
    );
  }

  // Full screen/tab routing (B2 restore): dashboard, checkin, sites, roster,
  // incidents, people, armoury, reports and gate log. The Command Center
  // drawer remains available from every screen.
  let screen: React.ReactNode;
  switch (activeTab) {
    case "checkin":
      screen = <PatrolCheckIn />;
      break;
    case "sites-qr":
      screen = <SiteList onSelectSite={() => {}} onEditSite={() => {}} onAddSite={() => {}} subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
    case "roster":
      screen = <DeploymentRoster />;
      break;
    case "incidents":
      screen = <Dashboard onNavigate={handleNavigate} subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
    case "people":
      screen = <PeopleManager />;
      break;
    case "armoury":
      screen = <ArmouryLedger />;
      break;
    case "reports":
      screen = <MorningReport subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
    case "gate-log":
      screen = <VisitorGateLog onBack={() => setActiveTab("dashboard")} onNavigate={handleNavigate} />;
      break;
    case "command":
      screen = <Dashboard onNavigate={handleNavigate} subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
    default:
      screen = <Dashboard onNavigate={handleNavigate} subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
  }

  // Main role-agnostic dashboard / command hub page — render with ErrorBoundary
  return (
    <ErrorBoundary onReload={() => window.location.reload()}>
      <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
        <div key={dataVersion} className="space-y-4">
          {screen}
          <CommandCenterDrawer
            open={showCommandDrawer}
            onClose={() => setShowCommandDrawer(false)}
            onNavigate={handleNavigate}
          />
        </div>
      </AppShell>
    </ErrorBoundary>
  );
}