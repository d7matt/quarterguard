import { CheckIcon } from "./CheckIcon";

import { BrandLockup } from "./BrandMark";
import { BottomNav } from "./BottomNav";
import type { TabId } from "../brand";

type AppShellProps = {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
  children: React.ReactNode;
};

export function AppShell({ activeTab, onNavigate, children }: AppShellProps) {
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
          <div className="px-4 py-2">
            <div className="flex items-center justify-between gap-3">
              <BrandLockup />
              <span
                title="Data stays on this device and works offline"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-semibold text-emerald-900 ring-1 ring-emerald-200"
              >
                <CheckIcon className="h-3.5 w-3.5" />
                Offline OK
              </span>
            </div>

            <div className="mt-1 flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-700 sm:text-sm">{todayLabel}</p>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-5">
          {activeTab !== "dashboard" && (
            <button
              onClick={() => onNavigate("dashboard")}
              className="mb-3 inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-navy-950 hover:bg-slate-100"
            >
              ← Command Hub
            </button>
          )}
          {children}
        </main>

        <BottomNav activeTab={activeTab} onNavigate={onNavigate} />
      </div>
    </div>
  );
}