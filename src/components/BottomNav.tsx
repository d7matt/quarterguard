import type { TabId } from "../brand";
import { tabs } from "../brand";
import { TabIcon } from "./TabIcon";

type BottomNavProps = {
  activeTab: TabId;
  onNavigate: (tab: TabId) => void;
};

const TAB_BASE =
  "flex min-h-11 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[0.75rem] font-semibold leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 sm:text-xs";

const TAB_INACTIVE =
  "text-slate-600 hover:bg-slate-50 hover:text-navy-950";

const TAB_ACTIVE = "bg-emerald-50 text-emerald-900";

export function BottomNav({ activeTab, onNavigate }: BottomNavProps) {
  // Map unknown to dashboard
  const normalized = ["dashboard", "checkin", "reports", "command"].includes(activeTab) ? activeTab : "dashboard";

  return (
    <nav aria-label="Primary" className="border-t border-slate-200 bg-white">
      <div className="mx-auto w-full max-w-3xl px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1">
        <div className="grid grid-cols-4 gap-1">
          {tabs.map((tab) => {
            const isActive = normalized === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id as TabId)}
                aria-current={isActive ? "page" : undefined}
                className={`${TAB_BASE} ${isActive ? TAB_ACTIVE : TAB_INACTIVE}`}
              >
                <TabIcon name={tab.icon as any} className={`h-5 w-5 ${isActive ? "text-emerald-700" : "text-slate-500"}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}