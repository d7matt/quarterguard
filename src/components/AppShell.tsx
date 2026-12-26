import { useState, useEffect, useCallback } from "react";
import { CheckIcon } from "./CheckIcon";
import { BrandLockup } from "./BrandMark";
import { BottomNav } from "./BottomNav";
import { brand, type TabId } from "../brand";
import { getAuthContext, isSupabaseAuthenticated, isDemoSandboxActivated } from "../lib/auth";
import { RoleAuthModal } from "./auth/RoleAuthModal";
import { getSyncStatus, registerSyncTriggers, syncNow } from "../storage/cloudSync";

type AppShellProps = {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
  children: React.ReactNode;
  hideNav?: boolean;
};

export function AppShell({ activeTab, onNavigate, children, hideNav = false }: AppShellProps) {
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    pill: string;
    queued: number;
    synced: boolean;
    syncing: boolean;
    offlineQueued: number;
  }>({ pill: "Offline · 0 Queued", queued: 0, synced: false, syncing: false, offlineQueued: 0 });
  const ctx = getAuthContext();
  const currentRole = ctx?.membership?.role;

  // Refresh sync status on mount, on online/resume triggers, and after saves.
  const refreshStatus = useCallback(async () => {
    const status = await getSyncStatus();
    setSyncStatus({
      pill: status.pill,
      queued: status.queued,
      synced: status.synced,
      syncing: status.syncing,
      offlineQueued: status.offlineQueued,
    });
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // Register durable store-and-forward sync triggers (Wave A):
  // (b) window online event, (c) Capacitor appStateChange resume.
  // (a) event save when online is handled by PatrolCheckIn / dataService callers.
  useEffect(() => {
    const unregister = registerSyncTriggers(() => {
      void refreshStatus();
    });
    return unregister;
  }, [refreshStatus]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-100">
      <div className="flex h-dvh w-full max-w-3xl flex-col overflow-hidden bg-white sm:m-4 sm:h-[calc(100dvh-2rem)] sm:rounded-3xl sm:ring-1 sm:ring-slate-900/10">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only fixed left-4 top-4 z-50 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy-950 shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
        >
          Skip to content
        </a>

        <header className="border-b border-slate-200 bg-white pt-[env(safe-area-inset-top)]">
          <div className="flex items-center justify-between gap-2 px-4 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <BrandLockup />
              <span className="text-[0.6875rem] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap">
                v{brand.version}
              </span>
              {isSupabaseAuthenticated() ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Online
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-700 ring-1 ring-slate-200 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                  Offline
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Sync status pill: Synced · HH:MM · Syncing (N) · Offline · N Queued */}
              <span
                title={syncStatus.syncing ? "Syncing outbox queue…" : syncStatus.synced ? "All events synced to cloud" : `Offline: ${syncStatus.offlineQueued} events queued locally`}
                className={`hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold ring-1 ${
                  syncStatus.syncing
                    ? "bg-amber-50 ring-amber-200 text-amber-900"
                    : syncStatus.synced
                    ? "bg-emerald-50 ring-emerald-200 text-emerald-900"
                    : "bg-slate-100 ring-slate-200 text-slate-700"
                }`}
              >
                {syncStatus.syncing ? (
                  <>
                    <span className="h-3 w-3 rounded-full animate-pulse bg-amber-500" />
                    Syncing ({syncStatus.queued})
                  </>
                ) : syncStatus.synced ? (
                  <>
                    <CheckIcon className="h-3 w-3 text-emerald-700" />
                    {syncStatus.pill}
                  </>
                ) : (
                  <>
                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                    {syncStatus.pill}
                  </>
                )}
              </span>

              {isSupabaseAuthenticated() ? (
                <span
                  title="Connected to Supabase Cloud"
                  className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200"
                >
                  <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                  Online
                </span>
              ) : (
                <span
                  title="Offline / Unauthenticated mode"
                  className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-700 ring-1 ring-slate-200"
                >
                  <span className="h-2 w-2 rounded-full bg-slate-400" />
                  Offline
                </span>
              )}

              <button
                onClick={async () => {
                  await syncNow();
                  void refreshStatus();
                  setShowAuthModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-navy-950 px-3 py-1 text-[0.75rem] font-semibold text-white shadow-sm hover:bg-navy-900 transition"
              >
                <span>👤</span>
                <span className="max-w-[100px] sm:max-w-[140px] truncate">{currentRole ?? "Sign In"}</span>
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {!isSupabaseAuthenticated() && !isDemoSandboxActivated() ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
              <h2 className="text-xl font-bold text-navy-950">Security Guard Authentication</h2>
              <p className="text-sm text-slate-600">Please sign in to access the Command Hub.</p>
              <button 
                onClick={() => setShowAuthModal(true)}
                className="px-6 py-3 bg-navy-950 text-white rounded-xl font-semibold"
              >
                Open Sign In / Guard PIN Login
              </button>
            </div>
          ) : (
            <>{children}</>
          )}
        </main>

        {!hideNav && <BottomNav activeTab={activeTab} onNavigate={onNavigate} />}

        {showAuthModal && <RoleAuthModal onClose={() => setShowAuthModal(false)} />}
      </div>
    </div>
  );
}
