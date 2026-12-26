import { useState } from "react";
import { CheckIcon } from "./CheckIcon";
import { BrandLockup } from "./BrandMark";
import { BottomNav } from "./BottomNav";
import { brand, type TabId } from "../brand";
import { getAuthContext, isSupabaseAuthenticated } from "../lib/auth";
import { RoleAuthModal } from "./auth/RoleAuthModal";

type AppShellProps = {
  activeTab: TabId;
  subView?: string;
  onNavigate: (tab: TabId) => void;
  children: React.ReactNode;
};

const TAB_NAMES: Record<TabId, string> = {
  dashboard: "Command Hub",
  "sites-qr": "Sites & Gate QRs",
  roster: "Deployment Roster",
  people: "People & Kit",
  armoury: "Armoury Ledger",
  incidents: "Incidents",
  checkin: "Patrol Check-In",
  reports: "Reports & Accounts",
  command: "Command Center",
};

export function AppShell({ activeTab, subView, onNavigate, children }: AppShellProps) {
  const [showAuthModal, setShowAuthModal] = useState(false);
  const ctx = getAuthContext();
  const currentRole = ctx?.membership?.role;
  const regionLabel = ctx?.membership?.regionId ? "Kampala Central" : "";

  const todayLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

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
          <div className="px-4 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BrandLockup />
                <span className="text-[0.6875rem] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                  v{brand.version}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isSupabaseAuthenticated() ? (
                  <span
                    title="Connected to Supabase Cloud"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200"
                  >
                    <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                    Online
                  </span>
                ) : (
                  <span
                    title="Offline / Unauthenticated mode"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[0.6875rem] font-semibold text-slate-700 ring-1 ring-slate-200"
                  >
                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                    Offline
                  </span>
                )}

                <button
                  onClick={() => setShowAuthModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-navy-950 px-3 py-1 text-[0.75rem] font-semibold text-white shadow-sm hover:bg-navy-900 transition"
                >
                  <span>👤</span>
                  <span className="max-w-[140px] truncate">{currentRole ?? "Sign In / Log In"}</span>
                  {regionLabel && <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded">Kampala</span>}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-700 sm:text-sm">{todayLabel}</p>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-5 space-y-4">
          {/* Dynamic Breadcrumbs */}
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs font-semibold text-slate-600 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
            <button onClick={() => onNavigate("dashboard")} className="hover:text-navy-950 flex items-center gap-1">
              <span>🏠</span> Command Hub
            </button>
            {activeTab !== "dashboard" && (
              <>
                <span className="text-slate-400">/</span>
                <button onClick={() => onNavigate(activeTab)} className="text-navy-950 font-bold hover:underline">
                  {TAB_NAMES[activeTab]}
                </button>
              </>
            )}
            {subView && (
              <>
                <span className="text-slate-400">/</span>
                <span className="text-emerald-700 font-bold">{subView}</span>
              </>
            )}
          </nav>

          {children}
        </main>

        <BottomNav activeTab={activeTab} onNavigate={onNavigate} />

        {showAuthModal && <RoleAuthModal onClose={() => setShowAuthModal(false)} />}
      </div>
    </div>
  );
}
