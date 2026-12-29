import { useState, useEffect } from "react";
import { listGuards, getDutyOfficer, updateGuard } from "../../storage/repositories/guards";
import { listSites, listRosterAssignments, getDatabase } from "../../storage/dataService";
import { listLogsByGuard } from "../../storage/repositories/logs";
import { getActiveArmouryLog } from "../../storage/repositories/armoury";
import type { Guard, PayStatement, Site, GuardCommendation, Region, Zone } from "../../types/domain";
import { GuardLookupInput } from "../common/GuardLookupInput";
import { PatrolCheckIn } from "../checkin/PatrolCheckIn";
import { getGuardShiftStatement } from "../../lib/roster";
import {
  getControlRoomDialNumber,
  getOpsManagerPhone,
  isOpsManagerPhoneConfigured,
  resolveEscalationRouting,
  appendCcLine,
  sendWhatsAppAlert,
} from "../../lib/whatsapp";
import { listPayStatements, acknowledgePayStatement } from "../../storage/repositories/payStatements";
import { listCommendationsForGuard } from "../../storage/repositories/commendations";
import {
  getLastWelfareAnswerUtc,
  recordWelfareEvent,
  scheduleNightWelfareNotifications,
  shouldPromptWelfareCheck,
  type WelfareDelivery,
} from "../../lib/welfare";
import { formatKampalaDate } from "../../lib/time";
import { GuardVerificationQrModal } from "../people/GuardVerificationQrModal";
import { isSupabaseAuthenticated, signOut, verifyGuardPin } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { isOnline } from "../../storage/cloudSync";
import {
  CAREER_LADDER,
  MICRO_DRILLS,
  computeCareerRank,
  computeEarnedBadges,
  evaluateMicroDrillAttempt,
  getCareerRankStep,
  getNextCareerRankStep,
  loadCompletedDrillIds,
  saveCompletedDrillIds,
  type MicroDrill,
} from "../../lib/microDrills";

export function GuardPortal({ onExit }: { onExit: () => void }) {
  const [_guards, setGuards] = useState<Guard[]>([]);
  const [guardsLoading, setGuardsLoading] = useState(true);
  const [sites, setSites] = useState<Site[]>([]);
  const [assignedSite, setAssignedSite] = useState<Site | null>(null);
  const [selectedGuard, setSelectedGuard] = useState<Guard | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<any>(null);
  const [payStatements, setPayStatements] = useState<PayStatement[]>([]);
  const [ackPinByStmt, setAckPinByStmt] = useState<Record<string, string>>({});
  const [ackErrorByStmt, setAckErrorByStmt] = useState<Record<string, string>>({});
  const [ackBusyId, setAckBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"HOME" | "PAY" | "ATTENDANCE" | "CAREER">("HOME");
  // Career & Training micro-drill state (V4.4.0)
  const [completedDrillIds, setCompletedDrillIds] = useState<string[]>([]);
  const [openDrillId, setOpenDrillId] = useState<string | null>(null);
  const [drillAnswers, setDrillAnswers] = useState<Record<number, number>>({});
  const [drillPin, setDrillPin] = useState("");
  const [drillFeedback, setDrillFeedback] = useState<{ kind: "error" | "ok"; message: string } | null>(null);
  const [savingDrill, setSavingDrill] = useState(false);
  const [dutyOfficer, setDutyOfficer] = useState<Guard | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [lastSosBody, setLastSosBody] = useState<string>("");
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [sosTimer, setSosTimer] = useState<number | null>(null);
  const [awakeCheck, setAwakeCheck] = useState(false);
  const [awakeCheckMissed, setAwakeCheckMissed] = useState(false);
  const [awakeCheckStatus, setAwakeCheckStatus] = useState<"sending" | WelfareDelivery | null>(null);

  // Weapon & attendance state (queried from real records, never hardcoded).
  const [weaponSerial, setWeaponSerial] = useState<string | null>(null);
  const [weaponRounds, setWeaponRounds] = useState<number | null>(null);
  const [streakShifts, setStreakShifts] = useState<number>(0);
  const [commendations, setCommendations] = useState<GuardCommendation[]>([]);
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [showQrBadge, setShowQrBadge] = useState(false);

  // Load guards on mount
  useEffect(() => {
    setGuardsLoading(true);
    (async () => {
      try {
        const db = await getDatabase();
        const [g, s, regs, zns] = await Promise.all([
          listGuards(),
          listSites(),
          db.regions.toArray(),
          db.zones.toArray(),
        ]);
        setGuards(g.filter((x) => x.active));
        setSites(s.filter((x) => x.active));
        setRegions(regs);
        setZones(zns);
        getDutyOfficer().then((doff) => setDutyOfficer(doff || null));
      } finally {
        setGuardsLoading(false);
      }
    })();
  }, []);

  // Determine the guard's assigned site from today's roster assignment so the
  // post orders shown are real (never hardcoded).
  useEffect(() => {
    if (!selectedGuard) {
      setAssignedSite(null);
      return;
    }
    (async () => {
      try {
        const rosters = await listRosterAssignments();
        const today = formatKampalaDate();
        const roster = rosters.find(
          (r) => r.assignedGuardId === selectedGuard.id && r.shiftDate === today && r.status !== "ABSENT"
        );
        const site = roster ? sites.find((s) => s.id === roster.siteId) ?? null : null;
        setAssignedSite(site ?? null);
      } catch {
        setAssignedSite(null);
      }
    })();
  }, [selectedGuard, sites]);

  // Query the guard's real active ArmouryLog (status === 'ISSUED') for their
  // issued weapon serial + rounds, falling back to "Unarmed Post — No Weapon Issued".
  useEffect(() => {
    if (!selectedGuard) {
      setWeaponSerial(null);
      setWeaponRounds(null);
      return;
    }
    (async () => {
      try {
        const activeLog = await getActiveArmouryLog(selectedGuard.id);
        if (activeLog) {
          setWeaponSerial(activeLog.weaponSerial);
          setWeaponRounds(activeLog.roundsIssued);
        } else {
          setWeaponSerial(null);
          setWeaponRounds(null);
        }
      } catch {
        setWeaponSerial(null);
        setWeaponRounds(null);
      }
    })();
  }, [selectedGuard]);

  // Compute attendance streak from real PatrolEvent history (consecutive clean
  // ALL_CLEAR shifts, counting back from the most recent logged shift).
  useEffect(() => {
    if (!selectedGuard) {
      setStreakShifts(0);
      return;
    }
    (async () => {
      try {
        const logs = await listLogsByGuard(selectedGuard.id);
        const byDate = logs
          .map((l) => ({ date: formatKampalaDate(new Date(l.timestampUtc)), status: l.status }))
          .sort((a, b) => b.date.localeCompare(a.date));
        let streak = 0;
        for (const entry of byDate) {
          if (entry.status === "ALL_CLEAR") {
            streak += 1;
          } else {
            break;
          }
        }
        setStreakShifts(streak);
      } catch {
        setStreakShifts(0);
      }
    })();
  }, [selectedGuard]);

  useEffect(() => {
    if (selectedGuard && authenticated) {
      const month = formatKampalaDate().slice(0, 7);
      getGuardShiftStatement(selectedGuard.id, month).then(setStatement);
      listPayStatements(selectedGuard.id).then(setPayStatements);
      listCommendationsForGuard(selectedGuard.id).then(setCommendations);
      setCompletedDrillIds(loadCompletedDrillIds(selectedGuard.id));

      // Schedule native repeating local notifications at 23:30, 01:00, 02:30, 04:00 (H8/H9).
      void scheduleNightWelfareNotifications(selectedGuard.name);

      // Persistent 90-minute night welfare check: only prompt inside 23:00–04:30 EAT
      // AND at least 90 minutes after the persisted `lastWelfareAnswerUtc`.
      const checkWelfare = async () => {
        if (awakeCheck || awakeCheckMissed) return;
        const lastAnswerUtc = await getLastWelfareAnswerUtc(selectedGuard.id);
        if (shouldPromptWelfareCheck(new Date(), lastAnswerUtc)) {
          setAwakeCheck(true);
        }
      };
      void checkWelfare();
      const interval = setInterval(() => {
        void checkWelfare();
      }, 60000);
      return () => clearInterval(interval);
    }
  }, [selectedGuard, authenticated, awakeCheck, awakeCheckMissed]);

  // The guard has 10 minutes to answer. Answering clears the timer.
  useEffect(() => {
    if (!awakeCheck || !selectedGuard) return;
    const timer = setTimeout(async () => {
      setAwakeCheck(false);
      setAwakeCheckMissed(true);
      setAwakeCheckStatus("sending");
      try {
        setAwakeCheckStatus(await recordWelfareEvent("AWAKE_CHECK_MISSED", selectedGuard.id, assignedSite?.id ?? null));
      } catch {
        setAwakeCheckStatus(null);
      }
    }, 10 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [awakeCheck, selectedGuard, assignedSite]);

  const escalationPlan = resolveEscalationRouting({
    site: assignedSite,
    zones,
    regions,
    fallbackPrimaryPhone: dutyOfficer?.phone,
  });

  const buildAlertPayload = (kind: "SOS" | "WELFARE_MISSED", gpsStr?: string) => {
    const base =
      kind === "SOS"
        ? `SOS Panic! Guard ${selectedGuard?.name ?? "Unknown"} (${selectedGuard?.badgeForceId ?? "N/A"}) at ${assignedSite?.name ?? "Unassigned Site"} needs immediate help. GPS: ${gpsStr ?? "check last site"}`
        : `Missed Welfare Check! Guard ${selectedGuard?.name ?? "Unknown"} (${selectedGuard?.badgeForceId ?? "N/A"}) at ${assignedSite?.name ?? "Unassigned Site"} did not acknowledge their night awake check.`;
    return appendCcLine(base, escalationPlan.ccLine);
  };

  const handleCopyAlert = async (targetLabel: string, phone: string, text: string) => {
    try {
      await navigator.clipboard.writeText(`${phone ? `To: ${phone}\n` : ""}${text}`);
      setCopiedTarget(targetLabel);
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      // Clipboard may be unavailable on older WebViews.
    }
  };

  const startSos = async () => {
    // SOS only works when a real Command Center #1 / Duty Officer phone number is configured.
    if (!escalationPlan.primaryPhone) return;
    const timer = window.setTimeout(async () => {
      setSosActive(true);
      let gpsStr = "GPS unavailable — check last site";
      try {
        const { Geolocation } = await import("@capacitor/geolocation");
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 5000 });
        if (pos && pos.coords) {
          gpsStr = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
        }
      } catch {
        if (typeof navigator !== "undefined" && navigator.geolocation) {
          try {
            const pos: any = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 5000 }));
            if (pos && pos.coords) {
              gpsStr = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
            }
          } catch {}
        }
      }

      const phone = escalationPlan.primaryPhone;
      const body = buildAlertPayload("SOS", gpsStr);
      setLastSosBody(body);
      const smsUrl = `sms:${phone}?body=${encodeURIComponent(body)}`;
      window.location.href = smsUrl;
    }, 3000);
    setSosTimer(timer as any);
  };

  const cancelSos = () => {
    if (sosTimer) clearTimeout(sosTimer);
    setSosTimer(null);
  };

  const startDirectEmergencySos = () => {
    const timer = window.setTimeout(async () => {
      setSosActive(true);
      const targetPhone = escalationPlan.primaryPhone || getControlRoomDialNumber();
      if (targetPhone === "999") {
        window.location.href = "tel:999";
        return;
      }
      let gpsStr = "GPS unavailable — check last site";
      try {
        const { Geolocation } = await import("@capacitor/geolocation");
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 5000 });
        if (pos?.coords) {
          gpsStr = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
        }
      } catch {
        // Fallback to tel dialer if GPS fails
      }
      const body = buildAlertPayload("SOS", gpsStr);
      setLastSosBody(body);
      window.location.href = `sms:${targetPhone}?body=${encodeURIComponent(body)}`;
    }, 3000);
    setSosTimer(timer as any);
  };

  const handlePortalSignOut = async () => {
    const res = await signOut();
    if (!res.ok) {
      setError(`Cannot sign out yet: ${res.unsentCount ?? 1} unsent record(s) waiting to sync.`);
      return;
    }
    onExit();
  };

  const sosDisabled = !isOpsManagerPhoneConfigured() && !dutyOfficer?.phone;

  if (!authenticated) {
    const directDial = escalationPlan.primaryPhone || getControlRoomDialNumber();
    return (
      <div className="max-w-md mx-auto p-5 sm:p-6 space-y-5 bg-white rounded-3xl border border-slate-200 shadow-sm mt-6 sm:mt-10">
        {/* H8: Direct Hold-to-SOS Emergency button accessible immediately before PIN login */}
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-center space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-900">Emergency Hold-to-SOS</p>
          <button
            type="button"
            onMouseDown={startDirectEmergencySos}
            onMouseUp={cancelSos}
            onMouseLeave={cancelSos}
            onTouchStart={startDirectEmergencySos}
            onTouchEnd={cancelSos}
            onTouchCancel={cancelSos}
            className={`w-full min-h-[56px] rounded-2xl font-black text-base tracking-wide text-white shadow-sm transition ${
              sosTimer ? "bg-rose-700 scale-[0.99]" : "bg-rose-600 hover:bg-rose-700"
            }`}
          >
            {sosTimer ? "HOLD 3 SECONDS FOR SOS…" : `🚨 HOLD TO SOS (${directDial === "999" ? "999 Emergency" : "Control Room"})`}
          </button>
          <p className="text-[11px] text-rose-800">
            {directDial === "999"
              ? "Hold 3 seconds to dial 999 Emergency Services immediately."
              : `Hold 3 seconds to alert Control Room (${directDial}).`}
          </p>
        </div>

        <div className="text-center space-y-1.5">
          <h2 className="text-xl font-bold text-navy-950">Guard PIN Portal</h2>
          <p className="text-sm text-slate-600">Select your name and enter your 4-digit PIN to access your post orders, notices, and attendance.</p>
        </div>

        <div className="space-y-4">
          {guardsLoading ? (
            <p role="status" className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-center text-sm font-medium text-slate-600">
              Loading guard list…
            </p>
          ) : (
            <GuardLookupInput
              label="Guard"
              requirePin
              value={selectedGuard?.id ?? null}
              onAuthenticate={(_guardId, guard) => {
                setSelectedGuard(guard);
                setAuthenticated(true);
                setError(null);
              }}
              onChange={(_guardId, guard) => {
                setSelectedGuard(guard);
                setError(null);
              }}
            />
          )}
          {error && <p role="alert" className="text-red-700 text-sm text-center font-medium">{error}</p>}
          <button
            type="button"
            disabled={guardsLoading}
            onClick={() => {
              if (!selectedGuard) {
                setError("Please select your guard profile.");
                return;
              }
              setError("Enter your 4-digit PIN above and tap Unlock.");
            }}
            className="w-full min-h-[48px] py-3 bg-navy-950 text-white rounded-2xl font-semibold text-sm shadow-sm disabled:opacity-60"
          >
            Access Guard Portal
          </button>
        </div>

        <div className="space-y-2 pt-1">
          {isSupabaseAuthenticated() && (
            <button
              type="button"
              onClick={() => void handlePortalSignOut()}
              className="w-full min-h-[48px] rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-center text-sm font-semibold text-rose-800 hover:bg-rose-100"
            >
              Sign Out
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[48px] rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-center text-sm font-semibold text-navy-950 hover:bg-slate-100"
          >
            &larr; Back to Staff Sign-In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto p-4">
      <div className="flex justify-between items-center gap-2 bg-navy-950 text-white p-4 rounded-2xl shadow-md">
        <div>
          <h2 className="text-lg font-bold">Welcome, {selectedGuard?.name}</h2>
          <p className="text-xs text-slate-300">Badge/ID: {selectedGuard?.badgeForceId} • Restricted Guard View</p>
          {commendations.length > 0 && (
            <p className="text-[10px] text-amber-400 font-bold mt-1">
              ⭐ {commendations.length} Commendations • Avg: {(commendations.reduce((acc, c) => acc + c.rating, 0) / commendations.length).toFixed(1)}/5.0
            </p>
          )}
        </div>
        <button
          onClick={() => {
            setAuthenticated(false);
            setSelectedGuard(null);
            setShowQrBadge(false);
            setActiveTab("HOME");
          }}
          className="bg-white/10 hover:bg-white/20 text-xs px-3 py-1.5 rounded-lg font-medium shrink-0"
        >
          Sign Out
        </button>
      </div>

      <button
        type="button"
        onClick={() => setShowQrBadge(true)}
        className="w-full rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 py-2.5 px-3 text-xs font-semibold hover:bg-emerald-100 transition min-h-[44px]"
      >
        Show Guard Verification QR Badge
      </button>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          onClick={() => setActiveTab("HOME")}
          className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
            activeTab === "HOME" ? "bg-navy-950 text-white border-navy-950" : "bg-white text-slate-500 border-slate-200"
          }`}
        >
          Check-In / SOS
        </button>
        <button
          onClick={() => setActiveTab("ATTENDANCE")}
          className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
            activeTab === "ATTENDANCE" ? "bg-navy-950 text-white border-navy-950" : "bg-white text-slate-500 border-slate-200"
          }`}
        >
          Attendance & Kit
        </button>
        <button
          onClick={() => setActiveTab("CAREER")}
          className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
            activeTab === "CAREER" ? "bg-navy-950 text-white border-navy-950" : "bg-white text-slate-500 border-slate-200"
          }`}
        >
          Career & Training
        </button>
        <button
          onClick={() => setActiveTab("PAY")}
          className={`py-2 px-2 text-xs font-bold rounded-xl border transition ${
            activeTab === "PAY" ? "bg-navy-950 text-white border-navy-950" : "bg-white text-slate-500 border-slate-200"
          }`}
        >
          My Pay
        </button>
      </div>

      {activeTab === "HOME" && (
        <>
          {/* SOS Button — first thing on the visible screen */}
          <div className="bg-rose-50 border border-rose-200 rounded-3xl p-6 text-center space-y-3">
            <h3 className="text-sm font-bold text-rose-900 uppercase tracking-widest">SOS Panic Button</h3>
            <button
              onMouseDown={startSos}
              onMouseUp={cancelSos}
              onMouseLeave={cancelSos}
              onTouchStart={startSos}
              onTouchEnd={cancelSos}
              onTouchCancel={cancelSos}
              disabled={sosDisabled}
              className={`w-32 h-32 mx-auto rounded-full border-8 flex items-center justify-center transition-all ${
                sosTimer ? 'bg-rose-600 border-rose-400 scale-110' : 'bg-rose-500 border-rose-200'
              } ${sosActive ? 'animate-ping' : ''} ${sosDisabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            >
              <span className="text-white font-black text-2xl">{sosTimer ? 'HOLD...' : 'SOS'}</span>
            </button>
            {sosDisabled ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-medium">
                ⚠️ SOS Disabled — Ask Manager to configure Duty Officer number in Settings
              </div>
            ) : (
              <div className="pt-2 space-y-2">
                <div>
                  <p className="text-[10px] text-rose-600 font-bold uppercase">Primary: Command Center #1</p>
                  <p className="text-sm font-black text-rose-900">{dutyOfficer?.name || "Command Center #1"}</p>
                  <p className="text-xs text-rose-700">{escalationPlan.primaryPhone || getOpsManagerPhone() || "Not configured"}</p>
                </div>
                {escalationPlan.ccLine && (
                  <p className="text-[11px] font-semibold text-rose-800 bg-rose-100/80 border border-rose-200 rounded-xl px-2.5 py-1.5">
                    {escalationPlan.ccLine}
                  </p>
                )}
                {(escalationPlan.backups.length > 0 || escalationPlan.ccRecipients.some((r) => r.phone)) && (
                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {escalationPlan.backups.map((b) => (
                      <button
                        key={b.slot}
                        type="button"
                        onClick={() => void sendWhatsAppAlert(b.phone, lastSosBody || buildAlertPayload("SOS"))}
                        className="rounded-lg bg-white border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                      >
                        CC #{b.slot} ({b.phone})
                      </button>
                    ))}
                    {escalationPlan.ccRecipients.filter((r) => r.phone).map((r) => (
                      <button
                        key={r.role}
                        type="button"
                        onClick={() => void sendWhatsAppAlert(r.phone, lastSosBody || buildAlertPayload("SOS"))}
                        className="rounded-lg bg-white border border-amber-300 px-2.5 py-1 text-[11px] font-semibold text-amber-900"
                      >
                        CC: {r.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleCopyAlert("SOS", escalationPlan.primaryPhone, lastSosBody || buildAlertPayload("SOS"))}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      {copiedTarget === "SOS" ? "Copied!" : "Copy Alert"}
                    </button>
                  </div>
                )}
              </div>
            )}
            <p className="text-[10px] text-rose-500 italic">{sosDisabled ? "SOS is disabled until a Duty Officer phone is configured." : "Hold for 3 seconds to trigger emergency SOS with GPS."}</p>
          </div>

          {/* Welfare Check Prompt */}
          {awakeCheck && (
            <div className="bg-amber-100 border-2 border-amber-500 p-6 rounded-3xl text-center space-y-4 animate-pulse">
              <h3 className="text-xl font-black text-amber-900 uppercase">Are You Awake?</h3>
              <p className="text-sm text-amber-800">Please acknowledge this welfare check within 10 minutes.</p>
              <button
                onClick={() => {
                  setAwakeCheck(false);
                  if (selectedGuard) {
                    void recordWelfareEvent("AWAKE_CONFIRMED", selectedGuard.id, assignedSite?.id ?? null).catch(() => {});
                  }
                }}
                className="w-full py-4 bg-amber-600 text-white rounded-2xl font-black text-lg shadow-lg"
              >
                I AM AWAKE & ALERT
              </button>
            </div>
          )}

          {awakeCheckMissed && (
            <div className="bg-red-100 border-2 border-red-500 p-4 rounded-3xl text-center space-y-2">
              <h3 className="text-lg font-bold text-red-900">⚠️ Welfare Check Missed</h3>
              <p className="text-xs text-red-800">
                {awakeCheckStatus === "sent"
                  ? "Missed check recorded and sent to the server. Call Command Center #1 now."
                  : awakeCheckStatus === "saved"
                    ? "NOT SENT YET. It is saved on this phone. Call Command Center #1 now."
                    : awakeCheckStatus === "no-site"
                      ? "NOT SENT. No site is on record for you. Call Command Center #1 now."
                      : awakeCheckStatus === "sending"
                        ? "Sending…"
                        : "NOT RECORDED. Call Command Center #1 now."}
              </p>
              {escalationPlan.ccLine && (
                <p className="text-[11px] font-semibold text-red-900">{escalationPlan.ccLine}</p>
              )}
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {escalationPlan.primaryPhone && (
                  <button
                    type="button"
                    onClick={() => void sendWhatsAppAlert(escalationPlan.primaryPhone, buildAlertPayload("WELFARE_MISSED"))}
                    className="rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    Alert CC #1 (Primary)
                  </button>
                )}
                {escalationPlan.backups.map((b) => (
                  <button
                    key={b.slot}
                    type="button"
                    onClick={() => void sendWhatsAppAlert(b.phone, buildAlertPayload("WELFARE_MISSED"))}
                    className="rounded-lg bg-white border border-red-300 px-2.5 py-1 text-[11px] font-semibold text-red-800"
                  >
                    CC #{b.slot}
                  </button>
                ))}
                {escalationPlan.ccRecipients.filter((r) => r.phone).map((r) => (
                  <button
                    key={r.role}
                    type="button"
                    onClick={() => void sendWhatsAppAlert(r.phone, buildAlertPayload("WELFARE_MISSED"))}
                    className="rounded-lg bg-white border border-amber-300 px-2.5 py-1 text-[11px] font-semibold text-amber-900"
                  >
                    CC: {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Gate Check-In Flow */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
                <span>QR</span> Gate Check-In
              </h3>
              <button
                type="button"
                onClick={() => setShowCheckIn((prev) => !prev)}
                className="rounded-xl bg-navy-950 text-white px-3 py-2 text-xs font-semibold min-h-[44px]"
              >
                {showCheckIn ? "Hide Check-In" : "Start Gate Check-In"}
              </button>
            </div>
            {!showCheckIn ? (
              <p className="text-xs text-slate-600">
                Scan your post QR code (or choose your site) to record a shift check-in directly.
              </p>
            ) : (
              <PatrolCheckIn
                embedded
                presetGuard={selectedGuard}
                presetPinVerified={true}
                presetSiteId={assignedSite?.id ?? null}
                onSaved={() => {
                  if (!selectedGuard) return;
                  listLogsByGuard(selectedGuard.id).then((logs) => {
                    const byDate = logs
                      .map((l) => ({ date: l.timestampUtc.slice(0, 10), status: l.status }))
                      .sort((a, b) => b.date.localeCompare(a.date));
                    let streak = 0;
                    for (const entry of byDate) {
                      if (entry.status === "ALL_CLEAR") streak += 1;
                      else break;
                    }
                    setStreakShifts(streak);
                  }).catch(() => {});
                }}
              />
            )}
          </div>

          {/* 1. My Assigned Post Today & Post Orders */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
              <span>📍</span> 1. My Assigned Post Today & Post Orders
            </h3>
            {assignedSite ? (
              <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs text-slate-700">
                <p className="font-semibold text-navy-950">{assignedSite.name} (Main Post)</p>
                <p>• Check-in Interval: Every {assignedSite.checkInIntervalMinutes} minutes</p>
                <p>{assignedSite.postOrders || "No specific post orders on file for this post."}</p>
                <p className="text-emerald-700 font-medium pt-1">Status: Active Deployment (Day Shift)</p>
              </div>
            ) : (
              <div className="p-3 bg-amber-50 rounded-xl space-y-1 text-xs text-amber-800">
                <p className="font-semibold text-amber-900">No site assigned for today</p>
                <p>Check back when your rostered shift begins.</p>
              </div>
            )}
          </div>

          {/* 2. Management Briefings & Notices */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
              <span>📢</span> 2. Management Briefings & Notices
            </h3>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              No management briefings posted yet. Check back or contact Command Center #1 for shift updates.
            </div>
          </div>
        </>
      )}

      {activeTab === "ATTENDANCE" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-xl space-y-1">
              <p className="font-semibold text-navy-950">Recent Attendance</p>
              {statement ? (
                <>
                  <p className="text-slate-600">This Month: {statement.shiftCount} shifts</p>
                  <p className="text-slate-600">Total Hours: {statement.totalHours}h</p>
                  <p className="text-amber-700 font-bold">Double Shifts: {statement.doubleShifts}</p>
                </>
              ) : (
                <>
                  <p className="text-slate-600">Yesterday: On Time (06:00 AM)</p>
                  <p className="text-slate-600">2 Days Ago: On Time (18:00 PM)</p>
                </>
              )}
              <p className="text-emerald-600 font-bold">Streak: {streakShifts} Shifts Clean</p>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl space-y-1">
              <p className="font-semibold text-navy-950">Issued Weapon & Armoury</p>
              {weaponSerial ? (
                <div className="space-y-1 text-slate-600">
                  <p className="font-semibold text-navy-950">{weaponSerial}</p>
                  <p>{weaponRounds ?? 0} rounds issued</p>
                  <p className="text-emerald-700 font-medium pt-1">Status: Active (ISSUED)</p>
                </div>
              ) : (
                <div className="p-2 bg-amber-50 rounded-xl text-xs text-amber-800">
                  <p className="font-semibold text-amber-900">Unarmed Post — No Weapon Issued</p>
                </div>
              )}
            </div>
          </div>

          {/* 4. My Monthly Shift Statement */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
              <span>📅</span> 3. My Monthly Shift Statement
            </h3>
            {statement && statement.shifts.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[10px] text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 font-bold uppercase">
                      <th className="p-2 border-b border-slate-100">Date</th>
                      <th className="p-2 border-b border-slate-100">Shift</th>
                      <th className="p-2 border-b border-slate-100">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {statement.shifts.slice(-5).reverse().map((r: any) => (
                      <tr key={r.id}>
                        <td className="p-2">{r.shiftDate}</td>
                        <td className="p-2">{r.shiftType}</td>
                        <td className="p-2 font-semibold">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-[9px] text-slate-600 mt-2 italic">* Showing last 5 shifts only. See Supervisor for full printout.</p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No shift records found for this month.</p>
            )}
          </div>
        </div>
      )}

      {activeTab === "CAREER" && selectedGuard && (() => {
        const effectiveDrillsCount = Math.max(selectedGuard.completedDrillsCount ?? 0, completedDrillIds.length);
        const currentStep = getCareerRankStep(selectedGuard.careerRank);
        const nextStep = getNextCareerRankStep(selectedGuard.careerRank);
        const badges = computeEarnedBadges(effectiveDrillsCount, commendations);
        const currentRankIdx = CAREER_LADDER.findIndex((s) => s.rank === currentStep.rank);

        const handleCompleteDrill = async (drill: MicroDrill) => {
          setDrillFeedback(null);
          const answers = [drillAnswers[0] ?? -1, drillAnswers[1] ?? -1];
          if (answers.some((a) => a < 0)) {
            setDrillFeedback({ kind: "error", message: "Answer both quick-check questions first." });
            return;
          }
          const check = evaluateMicroDrillAttempt(drill, answers);
          if (!check.passed) {
            setDrillFeedback({
              kind: "error",
              message: `You got ${check.score}/${check.total} right. Review the 3-point summary and try again.`,
            });
            return;
          }
          if (!/^\d{4}$/.test(drillPin.trim())) {
            setDrillFeedback({ kind: "error", message: "Enter your 4-digit PIN to sign off this drill." });
            return;
          }

          setSavingDrill(true);
          try {
            if (selectedGuard.pinHash) {
              const validPin = await verifyGuardPin(selectedGuard, drillPin.trim());
              if (!validPin) {
                setDrillFeedback({ kind: "error", message: "Incorrect PIN. Drill not signed off." });
                return;
              }
            }

            const updatedIds = completedDrillIds.includes(drill.id)
              ? completedDrillIds
              : [...completedDrillIds, drill.id];
            const newCount = Math.max(
              selectedGuard.completedDrillsCount ?? 0,
              updatedIds.length
            );
            const newRank = computeCareerRank(newCount, commendations.length, selectedGuard.careerRank);

            const saved = await updateGuard(selectedGuard.id, {
              completedDrillsCount: newCount,
              careerRank: newRank,
            });
            saveCompletedDrillIds(selectedGuard.id, updatedIds);
            setCompletedDrillIds(updatedIds);
            if (saved) setSelectedGuard(saved);
            setDrillPin("");
            setDrillAnswers({});
            setDrillFeedback({
              kind: "ok",
              message:
                newRank !== (selectedGuard.careerRank ?? "PROBATIONARY")
                  ? `Drill completed! Promoted to ${getCareerRankStep(newRank).label}.`
                  : `Drill completed and signed off (${newCount}/${MICRO_DRILLS.length} drills).`,
            });
          } catch {
            setDrillFeedback({ kind: "error", message: "Could not save drill completion. Try again." });
          } finally {
            setSavingDrill(false);
          }
        };

        return (
          <div className="space-y-4">
            {/* Career Ladder Progress */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Career Ladder</p>
                  <h3 className="text-base font-bold text-navy-950">{currentStep.label}</h3>
                  <p className="text-xs text-slate-500">{currentStep.description}</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold whitespace-nowrap">
                  {effectiveDrillsCount}/{MICRO_DRILLS.length} Drills
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {CAREER_LADDER.map((step, idx) => {
                  const unlocked = idx <= currentRankIdx;
                  return (
                    <div
                      key={step.rank}
                      className={`p-2 rounded-xl border text-[10px] ${
                        unlocked
                          ? "bg-navy-950 text-white border-navy-950"
                          : "bg-slate-50 text-slate-500 border-slate-200"
                      }`}
                    >
                      <p className="font-bold leading-tight">{step.shortLabel}</p>
                      <p className={unlocked ? "text-slate-300 mt-0.5" : "text-slate-600 mt-0.5"}>
                        {step.minDrills} drills • {step.minCommendations}⭐
                      </p>
                    </div>
                  );
                })}
              </div>

              {nextStep ? (
                <p className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                  Next rank: <strong className="text-navy-950">{nextStep.label}</strong> — needs{" "}
                  {Math.max(0, nextStep.minDrills - effectiveDrillsCount)} more drill(s) and{" "}
                  {Math.max(0, nextStep.minCommendations - commendations.length)} more client commendation(s).
                </p>
              ) : (
                <p className="text-[11px] text-emerald-800 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 font-medium">
                  Top rank reached! Keep completing drills and delivering great service.
                </p>
              )}
            </div>

            {/* Earned Badges */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-navy-950">Earned Badges</h3>
                <span className="text-[10px] font-semibold text-slate-500">
                  {commendations.length} commendation{commendations.length === 1 ? "" : "s"} • {effectiveDrillsCount} drill{effectiveDrillsCount === 1 ? "" : "s"}
                </span>
              </div>
              {badges.length === 0 ? (
                <p className="text-xs text-slate-500 italic bg-slate-50 p-3 rounded-xl">
                  Complete your first micro-drill or earn a client commendation to unlock badges.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {badges.map((badge) => (
                    <div
                      key={badge.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-50 border border-amber-200"
                    >
                      <span className="text-lg leading-none">{badge.icon}</span>
                      <div>
                        <p className="text-xs font-bold text-amber-950">{badge.label}</p>
                        <p className="text-[10px] text-amber-800">{badge.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 5-Minute Micro-Drills */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
              <div>
                <h3 className="text-sm font-bold text-navy-950">5-Minute Micro-Drills</h3>
                <p className="text-xs text-slate-500">Read the 3-point summary, pass the 2-question quick check, and sign off with your PIN.</p>
              </div>

              <div className="space-y-2.5">
                {MICRO_DRILLS.map((drill) => {
                  const isDone = completedDrillIds.includes(drill.id);
                  const isOpen = openDrillId === drill.id;
                  return (
                    <div
                      key={drill.id}
                      className={`border rounded-xl p-3 space-y-2 ${
                        isDone ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 bg-slate-50/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-navy-950">{drill.title}</p>
                          <p className="text-[10px] text-slate-500">{drill.category} • {drill.durationMinutes} min</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenDrillId(isOpen ? null : drill.id);
                            setDrillAnswers({});
                            setDrillPin("");
                            setDrillFeedback(null);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap ${
                            isDone
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-navy-950 text-white"
                          }`}
                        >
                          {isDone ? "✓ Done" : isOpen ? "Close" : "Start"}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="pt-2 border-t border-slate-200 space-y-3">
                          <div className="bg-white p-2.5 rounded-lg border border-slate-100 space-y-1">
                            <p className="text-[10px] font-bold uppercase text-slate-600">3-Point Summary</p>
                            <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-700">
                              {drill.summary.map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>
                          </div>

                          <div className="space-y-2.5">
                            {drill.questions.map((q, qIdx) => (
                              <div key={qIdx} className="space-y-1">
                                <p className="text-[11px] font-semibold text-navy-950">
                                  Q{qIdx + 1}. {q.question}
                                </p>
                                <div className="space-y-1">
                                  {q.options.map((opt, optIdx) => (
                                    <label
                                      key={optIdx}
                                      className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] cursor-pointer ${
                                        drillAnswers[qIdx] === optIdx
                                          ? "bg-navy-950 text-white border-navy-950"
                                          : "bg-white text-slate-700 border-slate-200"
                                      }`}
                                    >
                                      <input
                                        type="radio"
                                        name={`${drill.id}-q${qIdx}`}
                                        checked={drillAnswers[qIdx] === optIdx}
                                        onChange={() => setDrillAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                                        className="mt-0.5"
                                      />
                                      <span>{opt}</span>
                                    </label>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>

                          {!isDone && (
                            <div className="flex flex-col sm:flex-row gap-2 pt-1">
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={4}
                                value={drillPin}
                                onChange={(e) => setDrillPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                                placeholder="4-digit PIN"
                                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                              />
                              <button
                                type="button"
                                disabled={savingDrill}
                                onClick={() => handleCompleteDrill(drill)}
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
                              >
                                {savingDrill ? "Saving..." : "Sign Off Drill"}
                              </button>
                            </div>
                          )}

                          {drillFeedback && (
                            <p
                              className={`text-[11px] font-medium p-2 rounded-lg ${
                                drillFeedback.kind === "ok"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {drillFeedback.message}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {activeTab === "PAY" && (
        <div className="space-y-4">
          <h2 className="font-bold text-navy-950 px-1">My Pay & Deductions Statements</h2>
          {payStatements.length === 0 ? (
            <p className="text-sm text-slate-500 bg-slate-50 p-4 rounded-xl text-center italic">No pay statements available.</p>
          ) : (
            payStatements.map((s) => (
              <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-navy-950">{s.monthLabel}</h3>
                    <p className="text-[10px] text-slate-500">Statement ID: {s.id}</p>
                  </div>
                  <div className={`px-2 py-1 rounded-lg text-[10px] font-bold ${s.acknowledgedAtUtc ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {s.acknowledgedAtUtc ? 'ACKNOWLEDGED' : 'PENDING'}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-slate-50 p-2 rounded-lg"><span className="text-slate-600">Base:</span> {s.basePayUgx.toLocaleString()}</div>
                  <div className="bg-slate-50 p-2 rounded-lg"><span className="text-slate-600">Overtime:</span> {s.overtimeUgx.toLocaleString()}</div>
                  <div className="bg-slate-50 p-2 rounded-lg"><span className="text-slate-600">Allowances:</span> {s.allowancesUgx.toLocaleString()}</div>
                  <div className="bg-slate-50 p-2 rounded-lg"><span className="text-slate-600">NSSF (5%):</span> {s.nssfEmployeeUgx.toLocaleString()}</div>
                  <div className="bg-slate-50 p-2 rounded-lg"><span className="text-slate-600">PAYE:</span> {s.payeTaxUgx.toLocaleString()}</div>
                  <div className="bg-rose-50 p-2 rounded-lg border border-rose-100"><span className="text-rose-400">Advances:</span> {s.advancesUgx.toLocaleString()}</div>
                  <div className="bg-rose-50 p-2 rounded-lg border border-rose-100"><span className="text-rose-400">Kit Deductions:</span> {s.kitDeductionsUgx.toLocaleString()}</div>
                  <div className="bg-emerald-50 p-2 rounded-lg border border-emerald-100 font-bold"><span className="text-emerald-700">Net Pay:</span> {s.netPayUgx.toLocaleString()}</div>
                </div>

                {!s.acknowledgedAtUtc && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        aria-label={`4-digit PIN to acknowledge ${s.monthLabel} payslip`}
                        value={ackPinByStmt[s.id] ?? ""}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                          setAckPinByStmt((prev) => ({ ...prev, [s.id]: v }));
                          setAckErrorByStmt((prev) => ({ ...prev, [s.id]: "" }));
                        }}
                        placeholder="4-digit PIN"
                        className="w-32 min-h-[48px] rounded-xl border border-slate-300 px-3 py-2 text-center text-sm font-mono text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        disabled={ackBusyId === s.id || (ackPinByStmt[s.id] ?? "").length !== 4}
                        onClick={async () => {
                          const pin = (ackPinByStmt[s.id] ?? "").trim();
                          if (!/^\d{4}$/.test(pin)) {
                            setAckErrorByStmt((prev) => ({ ...prev, [s.id]: "Enter your 4-digit PIN." }));
                            return;
                          }
                          setAckBusyId(s.id);
                          setAckErrorByStmt((prev) => ({ ...prev, [s.id]: "" }));
                          try {
                            const now = new Date().toISOString();
                            if (!supabase || !isSupabaseAuthenticated() || !isOnline()) {
                              setAckErrorByStmt((prev) => ({
                                ...prev,
                                [s.id]: "Connect to internet to sign payslip with your 4-digit PIN",
                              }));
                              return;
                            }
                            const { data, error: rpcErr } = await supabase.rpc("acknowledge_pay_statement", {
                              p_statement_id: s.id,
                              p_pin: pin,
                            });
                            const ok = !rpcErr && (data === true || (data && typeof data === "object" && (data as any).ok === true));
                            if (!ok) {
                              const reason = data && typeof data === "object" ? (data as any).reason : undefined;
                              const reasonMap: Record<string, string> = {
                                LOCKED: "PIN locked — try again later",
                                INVALID_PIN: "Wrong 4-digit PIN",
                                NO_PIN_SET: "No 4-digit PIN set — contact HR",
                                NOT_FOUND: "Payslip not found",
                              };
                              const msg =
                                (reason && reasonMap[reason]) ||
                                rpcErr?.message ||
                                (data as any)?.error ||
                                "Wrong 4-digit PIN";
                              setAckErrorByStmt((prev) => ({ ...prev, [s.id]: msg }));
                              return;
                            }
                            const ackTime = (data && typeof data === "object" && (data as any).acknowledged_at_utc) || now;
                            await acknowledgePayStatement(s.id, ackTime, now);
                            setAckPinByStmt((prev) => ({ ...prev, [s.id]: "" }));
                            listPayStatements(selectedGuard!.id).then(setPayStatements);
                          } finally {
                            setAckBusyId(null);
                          }
                        }}
                        className="flex-1 min-h-[48px] py-2 bg-navy-900 text-white rounded-xl font-bold text-xs shadow-sm disabled:opacity-50"
                      >
                        {ackBusyId === s.id ? "Verifying…" : "Acknowledge Payslip"}
                      </button>
                    </div>
                    {ackErrorByStmt[s.id] && (
                      <p className="text-xs text-red-700 font-medium">{ackErrorByStmt[s.id]}</p>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <div className="pt-2">
        <button
          onClick={onExit}
          className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold text-xs"
        >
          Sign Out & Return to Hub
        </button>
      </div>

      <GuardVerificationQrModal
        guard={selectedGuard}
        open={showQrBadge}
        onClose={() => setShowQrBadge(false)}
      />
    </div>
  );
}
