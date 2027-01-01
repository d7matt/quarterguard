import { useCallback, useEffect, useRef, useState } from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { brand, type TabId } from "./brand";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/LoadingState";
import { ClientPortal } from "./components/client/ClientPortal";
import { GuardPortal } from "./components/guard/GuardPortal";
import { getAuthContext, signOutUser, subscribeToAuth, type AuthContext } from "./lib/auth";
import { getCommandCenterContacts, getOpsManagerPhone, sendWhatsAppAlert } from "./lib/whatsapp";
import { syncAll, registerSyncTriggers } from "./storage/cloudSync";
import { requestNotificationPermissions, setupPushNotifications } from "./lib/notifications";
// V5.4.0: setupPushNotificationsAndChannels is a local alias combining setupPushNotifications + channel creation
import { CommandCenterDrawer } from "./components/common/CommandCenterDrawer";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { Dashboard } from "./components/dashboard/Dashboard";
import { getCompanySubscription, getLastVerifiedServerUtc, listSites } from "./storage/dataService";
import { evaluateSubscriptionState, type EvaluationResult } from "./lib/subscription";
import { PatrolCheckIn } from "./components/checkin/PatrolCheckIn";
import { IncidentReportForm } from "./components/checkin/IncidentReportForm";
import { DeploymentRoster } from "./components/roster/DeploymentRoster";
import { EmptyPostRescueView } from "./components/roster/EmptyPostRescueView";
import { PeopleManager } from "./components/people/PeopleManager";
import { AddGuardForm } from "./components/people/AddGuardForm";
import { ArmouryLedger } from "./components/armoury/ArmouryLedger";
import { VisitorGateLog } from "./components/gate/VisitorGateLog";
import { DigitalOccurrenceBook } from "./components/ob/DigitalOccurrenceBook";
import { RapidResponseBoard } from "./components/dispatch/RapidResponseBoard";
import { K9RegistryManager } from "./components/k9/K9RegistryManager";
import { CommandCenterSettings } from "./components/sites/CommandCenterSettings";
import { SiteList } from "./components/sites/SiteList";
import { SiteForm } from "./components/sites/SiteForm";
import { QrView } from "./components/sites/QrView";
import { MorningReport } from "./components/reports/MorningReport";
import { VerifyGuardBadgeView } from "./components/public/VerifyGuardBadgeView";
import { QuarterGuardHqConsole } from "./components/hq/QuarterGuardHqConsole";
import { canAccessHqConsole } from "./lib/hq";
import { readVerifyGuardIdFromSearch } from "./lib/guardBadge";
import { DeviceSync } from "./components/sync/DeviceSync";
import type { Site } from "./types/domain";

type SitesView = { mode: "list" } | { mode: "form"; site?: Site } | { mode: "qr"; site: Site };

function SitesScreen({
  view,
  setView,
  onOpenOb,
  subState,
  unpaidBalance,
}: {
  view: SitesView;
  setView: (view: SitesView) => void;
  onOpenOb: (site: Site) => void;
  subState?: string;
  unpaidBalance?: number;
}) {
  const toList = () => setView({ mode: "list" });

  if (view.mode === "form") return <SiteForm site={view.site} onSave={toList} onCancel={toList} />;
  if (view.mode === "qr") {
    return <QrView site={view.site} onBack={toList} onUpdate={(site) => setView({ mode: "qr", site })} />;
  }
  return (
    <SiteList
      onSelectSite={(site) => setView({ mode: "qr", site })}
      onEditSite={(site) => setView({ mode: "form", site })}
      onAddSite={() => setView({ mode: "form" })}
      onOpenOb={onOpenOb}
      subState={subState}
      unpaidBalance={unpaidBalance}
    />
  );
}

function IncidentsScreen({ onDone }: { onDone: () => void }) {
  const [sites, setSites] = useState<Site[] | null>(null);
  useEffect(() => {
    void listSites().then(setSites);
  }, []);
  if (!sites) return <LoadingState label="Loading sites" />;
  return <IncidentReportForm sites={sites} onSaved={onDone} onCancel={onDone} />;
}

function PeopleScreen({ onOpenK9 }: { onOpenK9: () => void }) {
  const [added, setAdded] = useState(0); // reloads the list after adding someone
  return (
    <>
      <button
        type="button"
        onClick={onOpenK9}
        className="w-full rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left flex items-center justify-between hover:bg-amber-100 transition"
      >
        <div>
          <p className="text-sm font-bold text-amber-950">🐕 K9 Dog Registry &amp; Vet Clearance</p>
          <p className="text-xs text-amber-800">Manage K9 handler pairs, rabies expiry gates &amp; feeding logs</p>
        </div>
        <span className="text-xs font-bold text-amber-900">Open →</span>
      </button>
      <AddGuardForm onAdded={() => setAdded((n) => n + 1)} />
      <PeopleManager key={added} />
    </>
  );
}

async function handleSignOutClick() {
  // Use the unified signOutUser handler so Sign Out always switches back
  // to the Sign-In screen in < 100ms without hanging, for all roles.
  // The signOutUser function now shows a 3-choice in-app modal (Sync & Sign Out,
  // Export Full Backup JSON then Sign Out, or Keep Working/Dismiss) instead of
  // browser window.confirm(). The modal handles all three cases internally.
  const result = await signOutUser();
  if (!result.ok && result.unsentCount !== undefined && result.unsentCount > 0) {
    // signOutUser already handled the unsent records via the modal.
    // If somehow we get here with unsent records and no modal action, abort.
    // No additional confirm needed — the modal already resolved the action.
  }
}

export default function App() {
  const [verifyGuardId, setVerifyGuardId] = useState<string | null>(() => readVerifyGuardIdFromSearch());
  const [auth, setAuth] = useState<AuthContext | null>(getAuthContext());
  const [isReady, setIsReady] = useState(false);
  // const [dataVersion, setDataVersion] = useState(0); // redraws the Dashboard after a download (unused since v5.4.4)
  const [subResult, setSubResult] = useState<EvaluationResult | null>(null);
  const [unpaidBalance, setUnpaidBalance] = useState<number>(0);
  const role = auth?.membership?.role;

  const [activeTab, setActiveTab] = useState<TabId>(role === "CLIENT" ? "incidents" : "dashboard");
  const [showCommandDrawer, setShowCommandDrawer] = useState(false);
  const [history, setHistory] = useState<TabId[]>([]);
  const [sitesView, setSitesView] = useState<SitesView>({ mode: "list" });
  const [obSiteId, setObSiteId] = useState<string | null>(null);
  const [guardView, setGuardView] = useState<"portal" | "checkin">("portal");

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
    void refreshSubscription();
  }, [refreshSubscription, auth]);

  useEffect(() => subscribeToAuth(setAuth), []);

  // Request notification permissions and set up local notifications after login.
  useEffect(() => {
    if (auth?.membership) {
      void requestNotificationPermissions().catch(() => {});
    }
  }, [auth]);

  // Initialize push notifications on authenticated startup (Blocker #5).
  useEffect(() => {
    if (auth?.membership) {
      void setupPushNotifications().catch(() => {});
    }
  }, [auth]);

  // Send queued records again when signal returns or the app comes back to the front.
  useEffect(() => registerSyncTriggers(() => {
    // setDataVersion((v) => v + 1); // no longer needed (v5.4.4)
    void refreshSubscription();
  }), [refreshSubscription]);

  useEffect(() => {
    if (!auth?.membership) return;
    void syncAll()
      .then(() => {
        // setDataVersion((v) => v + 1); // no longer needed (v5.4.4)
        void refreshSubscription();
      })
      .catch(() => {}); // sync retries on the next trigger
  }, [auth, refreshSubscription]);

  useEffect(() => {
    // Render quickly; sync never blocks the screen.
    const timer = setTimeout(() => setIsReady(true), 500);
    return () => clearTimeout(timer);
  }, []);

  const handleNavigate = useCallback((tab: TabId) => {
    if (tab === "command") {
      setShowCommandDrawer(true);
      return;
    }
    if (tab === "hq-console" && !canAccessHqConsole(auth)) {
      return;
    }
    setSitesView({ mode: "list" });
    setHistory((h) => (tab === "dashboard" ? [] : tab === activeTab ? h : [...h, activeTab]));
    setActiveTab(tab);
  }, [activeTab, auth]);

  const canGoBack = showCommandDrawer || activeTab !== "dashboard";

  // One step back: close the drawer, leave a site form or QR, then return to the previous screen.
  const goBack = () => {
    if (showCommandDrawer) return setShowCommandDrawer(false);
    if (activeTab === "sites-qr" && sitesView.mode !== "list") return setSitesView({ mode: "list" });
    setActiveTab(history[history.length - 1] ?? "dashboard");
    setHistory((h) => h.slice(0, -1));
  };

  // The phone's own back button does the same, and leaves the app only from Home.
  const backRef = useRef<() => void>(() => {});
  backRef.current = () => (canGoBack ? goBack() : void CapacitorApp.exitApp());
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapacitorApp.addListener("backButton", () => backRef.current());
    return () => void listener.then((l) => l.remove());
  }, []);

  // Public anti-impostor QR badge verification runs BEFORE the login wall.
  if (verifyGuardId) {
    return (
      <VerifyGuardBadgeView
        guardId={verifyGuardId}
        onContinueToApp={() => {
          if (typeof window !== "undefined" && window.history?.replaceState) {
            const url = new URL(window.location.href);
            url.searchParams.delete("verifyGuard");
            window.history.replaceState({}, "", url.toString());
          }
          setVerifyGuardId(null);
        }}
      />
    );
  }

  if (!isReady || !auth) {
    return (
      <AppShell activeTab={activeTab} onNavigate={handleNavigate} hideNav>
        <LoadingState label="Opening your local records" />
      </AppShell>
    );
  }

  const isSuspended = subResult?.state === "SUSPENDED";

  if (isSuspended) {
    const dutyOfficerPhone = getOpsManagerPhone().trim();
    const ccBackups = getCommandCenterContacts().filter((c) => !c.isPrimary);
    const hasDutyOfficer = dutyOfficerPhone.length > 0;

    const getLiveGpsText = async (): Promise<string> => {
      try {
        const { Geolocation } = await import("@capacitor/geolocation");
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 5000 });
        if (pos?.coords) {
          return `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
        }
      } catch {
        if (typeof navigator !== "undefined" && navigator.geolocation) {
          try {
            const pos = await new Promise<GeolocationPosition>((res, rej) =>
              navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 5000 }),
            );
            return `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
          } catch {}
        }
      }
      return "GPS unavailable";
    };

    const sendEmergencySosSms = async () => {
      if (!hasDutyOfficer) return;
      const gpsText = await getLiveGpsText();
      // V5.4.0: Honest button text — Hold 3s for Emergency SMS / 999 Call
      const body = `EMERGENCY SOS! Need immediate help. GPS: ${gpsText}`;
      window.location.href = `sms:${dutyOfficerPhone}?body=${encodeURIComponent(body)}`;
    };

    const sendEmergencySosWhatsApp = async (phone?: string) => {
      const target = (phone ?? dutyOfficerPhone).trim();
      if (!target) return;
      const gpsText = await getLiveGpsText();
      const body = `EMERGENCY SOS! Need immediate help. GPS: ${gpsText}`;
      await sendWhatsAppAlert(target, body);
    };

    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white p-6 text-center">
        <div className="w-20 h-20 bg-red-600 rounded-full flex items-center justify-center mb-6 animate-pulse">
          <span className="text-4xl font-bold">!</span>
        </div>
        <h1 className="text-3xl font-bold mb-2">Account Suspended</h1>
        <p className="text-slate-200 mb-6 text-lg">Overdue Subscription Balance</p>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 w-full max-w-sm mb-8">
          <div className="text-sm text-slate-500 uppercase tracking-wider mb-1">Unpaid Balance</div>
          <div className="text-2xl font-mono font-bold text-red-400">
            {unpaidBalance.toLocaleString()} UGX
          </div>
          <div className="mt-4 pt-4 border-t border-slate-800">
            <div className="text-sm text-slate-500 mb-1">
              {hasDutyOfficer ? "Command Center #1 (Primary SOS)" : "SOS Unavailable"}
            </div>
            <div className={`text-lg font-bold ${hasDutyOfficer ? "text-white" : "text-amber-400"}`}>
              {hasDutyOfficer ? dutyOfficerPhone : "Configure Control Room Duty Officer Phone"}
            </div>
          </div>
        </div>

        <div className="w-full max-w-sm space-y-3">
          {!hasDutyOfficer && (
            <p className="rounded-lg border border-amber-500/40 bg-amber-950/60 px-3 py-2 text-xs font-semibold text-amber-200">
              No Duty Officer phone cached — use 999 emergency dialer below or configure it online.
            </p>
          )}
          <button
            type="button"
            disabled={!hasDutyOfficer}
            onClick={() => void sendEmergencySosSms()}
            className="w-full py-4 bg-red-600 hover:bg-red-700 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed rounded-xl font-bold text-lg transition-colors"
          >
            Emergency SOS Only (SMS + GPS)
          </button>
          <button
            type="button"
            disabled={!hasDutyOfficer}
            onClick={() => void sendEmergencySosWhatsApp()}
            className="w-full py-3 bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed rounded-xl font-semibold text-sm transition-colors"
          >
            Send SOS via WhatsApp (+ Live GPS)
          </button>
          <a
            href={hasDutyOfficer ? `tel:${dutyOfficerPhone}` : "tel:999"}
            className="block w-full py-3 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-xl font-bold text-sm text-white transition-colors"
          >
            {hasDutyOfficer ? `Call Duty Officer (${dutyOfficerPhone})` : "Call 999 Emergency Dialer"}
          </a>
          {ccBackups.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {ccBackups.map((b) => (
                <button
                  key={b.slot}
                  type="button"
                  onClick={() => void sendEmergencySosWhatsApp(b.phone)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  Backup CC #{b.slot} ({b.phone})
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                void syncAll()
                  .then(() => refreshSubscription())
                  .catch(() => {});
              }}
              className="py-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl font-semibold text-xs text-slate-100 transition-colors"
            >
              Retry Sync
            </button>
            <button
              type="button"
              onClick={handleSignOutClick}
              className="py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-xl font-semibold text-xs text-slate-200 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (role === "CLIENT") {
    return (
      <AppShell activeTab="incidents" onNavigate={() => {}} hideNav>
        {/* Never fall back to another client's ID. */}
        <ClientPortal clientId={auth.membership?.clientId ?? ""} subState={subResult?.state} />
      </AppShell>
    );
  }

  if (role === "GUARD") {
    return (
      <AppShell activeTab="checkin" onNavigate={() => {}} hideNav>
        <div className="max-w-2xl mx-auto p-4 space-y-3">
          {guardView === "portal" ? (
            <GuardPortal
              onExit={() => {
                // Switch view without signing out the authenticated session.
                setGuardView("checkin");
              }}
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => setGuardView("portal")}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                &larr; Return to Guard PIN Portal
              </button>
              <PatrolCheckIn />
            </>
          )}
        </div>
      </AppShell>
    );
  }

  // Screens are NOT keyed on dataVersion: a background sync must not wipe a half-filled form.
  let screen: React.ReactNode;
  switch (activeTab) {
    case "checkin":
      screen = <PatrolCheckIn />;
      break;
    case "device-sync":
      screen = <DeviceSync />;
      break;
    case "sites-qr":
      screen = (
        <SitesScreen
          view={sitesView}
          setView={setSitesView}
          onOpenOb={(site) => {
            setObSiteId(site.id);
            handleNavigate("occurrence-book");
          }}
          subState={subResult?.state}
          unpaidBalance={unpaidBalance}
        />
      );
      break;
    case "roster":
      screen = <DeploymentRoster />;
      break;
    case "empty-post-rescue":
      screen = <EmptyPostRescueView onBack={() => handleNavigate("dashboard")} />;
      break;
    case "incidents":
      screen = <IncidentsScreen onDone={() => handleNavigate("dashboard")} />;
      break;
    case "people":
      screen = <PeopleScreen onOpenK9={() => handleNavigate("k9-registry")} />;
      break;
    case "rapid-response":
      screen = <RapidResponseBoard onBack={goBack} />;
      break;
    case "k9-registry":
      screen = <K9RegistryManager />;
      break;
    case "armoury":
      screen = <ArmouryLedger />;
      break;
    case "reports":
      screen = <MorningReport subState={subResult?.state} unpaidBalance={unpaidBalance} />;
      break;
    case "gate-log":
      screen = <VisitorGateLog onBack={goBack} onNavigate={handleNavigate} />;
      break;
    case "occurrence-book":
      screen = <DigitalOccurrenceBook initialSiteId={obSiteId} />;
      break;
    case "command-settings":
      screen = <CommandCenterSettings />;
      break;
    case "hq-console":
      screen = canAccessHqConsole(auth) ? (
        <QuarterGuardHqConsole />
      ) : (
        <Dashboard
          onNavigate={handleNavigate}
          subState={subResult?.state}
          unpaidBalance={unpaidBalance}
        />
      );
      break;
    default:
      screen = (
        <>
          <Dashboard
            onNavigate={handleNavigate}
            subState={subResult?.state}
            unpaidBalance={unpaidBalance}
          />
          <p className="text-center text-[0.6875rem] text-slate-600">Version {brand.version}</p>
        </>
      );
  }

  return (
    <ErrorBoundary onReload={() => window.location.reload()}>
      <AppShell activeTab={activeTab} onNavigate={handleNavigate} onBack={activeTab !== "dashboard" ? goBack : undefined}>
        <>
          {screen}
          <CommandCenterDrawer
            open={showCommandDrawer}
            onClose={() => setShowCommandDrawer(false)}
            onNavigate={handleNavigate}
          />
        </>
      </AppShell>
    </ErrorBoundary>
  );
}
