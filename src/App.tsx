import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/LoadingState";
import { type TabId } from "./brand";
import { ClientPortal } from "./components/client/ClientPortal";
import { GuardPortal } from "./components/guard/GuardPortal";
import { getAuthContext, subscribeToAuth, type AuthContext } from "./lib/auth";
import { syncAll } from "./storage/cloudSync";
import { CommandCenterDrawer } from "./components/common/CommandCenterDrawer";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { Dashboard } from "./components/dashboard/Dashboard";

export default function App() {
  const [auth, setAuth] = useState<AuthContext | null>(getAuthContext());
  const [isReady, setIsReady] = useState(false);
  const role = auth?.membership?.role;

  const [activeTab, setActiveTab] = useState<TabId>(role === 'CLIENT' ? 'incidents' : "dashboard");
  const [showCommandDrawer, setShowCommandDrawer] = useState(false);

  useEffect(() => {
    return subscribeToAuth(setAuth);
  }, []);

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
          await syncAll();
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

  if (role === "CLIENT") {
    return (
      <AppShell activeTab="incidents" onNavigate={() => {}} hideNav>
        <ClientPortal clientId={auth?.membership?.clientId || "c-ntinda"} />
      </AppShell>
    );
  }

  if (role === "GUARD") {
    return (
      <AppShell activeTab="checkin" onNavigate={() => {}} hideNav>
        <div className="max-w-2xl mx-auto p-4">
          <GuardPortal onExit={() => {}} />
        </div>
      </AppShell>
    );
  }

  // Main role-agnostic dashboard / command hub page — render with ErrorBoundary
  return (
    <ErrorBoundary onReload={() => window.location.reload()}>
      <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
        <div className="space-y-4">
          <Dashboard onNavigate={handleNavigate} />
          {activeTab !== "dashboard" && (
            <div className="text-center py-12 text-slate-500">Page not found — showing dashboard</div>
          )}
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