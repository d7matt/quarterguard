import { useState } from "react";
import { BrandLockup } from "./BrandMark";
import { BottomNav } from "./BottomNav";
import { brand, type TabId } from "../brand";
import { isSupabaseAuthenticated, isDemoSandboxActivated, signOut } from "../lib/auth";
import { RoleAuthModal } from "./auth/RoleAuthModal";

type AppShellProps = {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
  children: React.ReactNode;
  hideNav?: boolean;
};

export function AppShell({ activeTab, onNavigate, children, hideNav = false }: AppShellProps) {
  const [showAuthModal, setShowAuthModal] = useState(false);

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
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[0.6875rem] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                  v{brand.version}
                </span>
                <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Online
                </span>
              </div>
            </div>
            {(isSupabaseAuthenticated() || isDemoSandboxActivated()) && (
              <button
                type="button"
                onClick={() => { void signOut(); }}
                className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Sign Out
              </button>
            )}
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

        {!hideNav && isSupabaseAuthenticated() && <BottomNav activeTab={activeTab} onNavigate={onNavigate} />}

        {showAuthModal && <RoleAuthModal onClose={() => setShowAuthModal(false)} />}
      </div>
    </div>
  );
}