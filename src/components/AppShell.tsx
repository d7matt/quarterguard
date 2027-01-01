import { useEffect, useRef, useState } from "react";
import { BrandLockup } from "./BrandMark";
import { BottomNav } from "./BottomNav";
import { type TabId } from "../brand";
import { isSupabaseAuthenticated, isDemoSandboxActivated } from "../lib/auth";
import { getSyncStatus } from "../storage/cloudSync";
import { RoleAuthModal } from "./auth/RoleAuthModal";

type AppShellProps = {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
  children: React.ReactNode;
  hideNav?: boolean;
  onBack?: () => void; // shows a Back button in the header
};

export function AppShell({ activeTab, onNavigate, children, hideNav = false, onBack }: AppShellProps) {
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [unsentCount, setUnsentCount] = useState(0);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const prevTabRef = useRef(activeTab);

  // Reset scroll position ONLY when activeTab changes (never on sync, logs, or data updates)
  useEffect(() => {
    if (prevTabRef.current !== activeTab && mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
      if (typeof window !== "undefined") window.scrollTo(0, 0);
    }
    prevTabRef.current = activeTab;
  }, [activeTab]);

  // Background sync status polling - NEVER touches scroll position
  useEffect(() => {
    let active = true;
    const refreshSync = () => {
      void getSyncStatus()
        .then((status) => {
          if (active) setUnsentCount(status.queued);
        })
        .catch(() => {});
    };
    const update = () => {
      setOnline(navigator.onLine);
      refreshSync();
    };
    refreshSync();
    const interval = window.setInterval(refreshSync, 5000);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("visibilitychange", refreshSync);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("visibilitychange", refreshSync);
    };
  }, []);

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-50">
      <div className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white sm:m-4 sm:h-[calc(100dvh-2rem)] sm:rounded-3xl sm:ring-1 sm:ring-slate-900/10 flex-1">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only fixed left-4 top-4 z-50 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy-950 shadow-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
        >
          Skip to content
        </a>

        {/* Persistent Top Safe-Area Header - rendered on ALL screens including Reports */}
        <header className="shrink-0 z-30 border-b border-slate-200 bg-white pt-[max(env(safe-area-inset-top),38px)] pb-2.5 px-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back"
                  className="h-12 w-12 shrink-0 rounded-full bg-slate-100 text-2xl font-bold text-navy-950"
                >
                  ←
                </button>
              )}
              <BrandLockup hideMark={!!onBack} />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {unsentCount > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-300">
                  {unsentCount} unsent
                </span>
              )}
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                  online ? "bg-emerald-50 text-emerald-900 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-300"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-600" : "bg-amber-600"}`} />
                {online ? "Online" : "Offline"}
              </span>
            </div>
          </div>
        </header>

        {/* Scrollable Content Container */}
        <main
          id="main-content"
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto overflow-x-hidden px-4 pt-3 pb-24 space-y-4"
        >
          {!isSupabaseAuthenticated() && !isDemoSandboxActivated() ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center">
              <h2 className="text-xl font-bold text-navy-950">Security Guard Authentication</h2>
              <p className="text-sm text-slate-600">Please sign in to access the Command Hub.</p>
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="min-h-[48px] px-6 py-3 bg-navy-950 text-white rounded-2xl text-sm font-semibold"
              >
                Open Sign In / Guard PIN Login
              </button>
            </div>
          ) : (
            <>{children}</>
          )}
        </main>

        {/* Bottom Nav - part of flex column, not floating */}
        {!hideNav && isSupabaseAuthenticated() && (
          <nav
            aria-label="Primary"
            className="shrink-0 bg-white border-t border-slate-200 pb-[max(env(safe-area-inset-bottom),6px)] z-30"
          >
            <BottomNav activeTab={activeTab} onNavigate={onNavigate} />
          </nav>
        )}

        {showAuthModal && <RoleAuthModal onClose={() => setShowAuthModal(false)} />}
      </div>
    </div>
  );
}
