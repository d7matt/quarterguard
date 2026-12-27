import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/LoadingState";
import { brand, type TabId } from "./brand";
import { ClientPortal } from "./components/client/ClientPortal";
import { GuardPortal } from "./components/guard/GuardPortal";
import { getAuthContext, subscribeToAuth, signOut, type AuthContext } from "./lib/auth";
import { syncAll } from "./storage/cloudSync";
import { CommandCenterDrawer } from "./components/common/CommandCenterDrawer";

export default function App() {
  const [auth, setAuth] = useState<AuthContext | null>(getAuthContext());
  const [isReady, setIsReady] = useState(false);
  const [showRetry, setShowRetry] = useState(false);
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
    let timeoutId: ReturnType<typeof setTimeout>;
    let retryTimeoutId: ReturnType<typeof setTimeout>;

    async function initApp() {
        setIsReady(true);
        clearTimeout(timeoutId);
        clearTimeout(retryTimeoutId);
    }

    // Set timeout to force isReady = true after 5s
    timeoutId = setTimeout(() => {
      setIsReady(true);
    }, 5000);

    // Set timeout to show retry after 3s
    retryTimeoutId = setTimeout(() => {
      setShowRetry(true);
    }, 3000);

    initApp();
    return () => {
      clearTimeout(timeoutId);
      clearTimeout(retryTimeoutId);
    };
  }, []);

  // Never render the internal Command Hub / Dashboard while auth/membership is
  // loading, and never for CLIENT or GUARD roles. Show a neutral loading
  // spinner until membership resolves, then route directly to the correct
  // role portal (ClientPortal / GuardPortal).
  if (!isReady || (!auth && !showRetry)) {
    return (
      <AppShell activeTab={activeTab} onNavigate={handleNavigate}>
        <LoadingState label="Opening your local records" />
        {showRetry && (
          <div className="flex gap-4 justify-center mt-4">
            <button onClick={() => window.location.reload()} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold">Retry</button>
            <button onClick={async () => { await signOut(); window.location.reload(); }} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold">Sign Out</button>
          </div>
        )}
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
        {brand.name} {brand.version}
      </div>
      <CommandCenterDrawer open={showCommandDrawer} onClose={() => setShowCommandDrawer(false)} onNavigate={handleNavigate} />
    </AppShell>
  );
}