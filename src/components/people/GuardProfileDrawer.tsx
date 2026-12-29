import { useState, useEffect } from "react";
import type { Guard, PayStatement, LeaveRequest } from "../../types/domain";
import { offboardGuard, updateGuard, setGuardSecrets } from "../../storage/repositories/guards";
import { hashGuardPin } from "../../lib/pin";
import { syncAll } from "../../storage/cloudSync";
import { getAuthContext, isSupabaseAuthenticated } from "../../lib/auth";
import { logAuditEvent } from "../../lib/audit";
import { createId } from "../../lib/id";
import { listPayStatements, savePayStatement } from "../../storage/repositories/payStatements";
import { listLeaveRequests, updateLeaveRequest } from "../../storage/repositories/leave";
import { listCommendationsForGuard } from "../../storage/repositories/commendations";
import type { GuardCommendation } from "../../types/domain";
import { GuardVerificationQrModal } from "./GuardVerificationQrModal";
import { MICRO_DRILLS, computeEarnedBadges, getCareerRankStep } from "../../lib/microDrills";

interface Props {
  guard: Guard | null;
  open: boolean;
  onClose: () => void;
  onUpdated?: (updated: Guard) => void;
}

const TABS = ["Today", "Profile & Readiness", "Deployment History", "Pay & Deductions", "Leave & Medical", "Directives & Conduct", "Offboard & Gear Clearance"] as const;
type Tab = (typeof TABS)[number];

function mask(value?: string) {
  if (!value) return "—";
  if (value.length <= 4) return "****";
  return "*".repeat(value.length - 4) + value.slice(-4);
}

export function GuardProfileDrawer({ guard, open, onClose, onUpdated }: Props) {
  const authRole = getAuthContext()?.membership?.role;
  const canEditReadiness =
    !isSupabaseAuthenticated() ||
    authRole === "DIRECTOR" ||
    authRole === "REGIONAL_MANAGER" ||
    authRole === "MANAGER" ||
    authRole === "OPS_MANAGER";

  const [tab, setTab] = useState<Tab>("Today");
  const [vettingStatus, setVettingStatus] = useState<"VERIFIED" | "PENDING" | "EXPIRED">("PENDING");
  const [vettingExpiryDate, setVettingExpiryDate] = useState("");
  const [trainingCompleted, setTrainingCompleted] = useState(false);
  const [standbyAvailable, setStandbyAvailable] = useState(false);
  const [personalPhone, setPersonalPhone] = useState("");
  const [readinessMsg, setReadinessMsg] = useState<string | null>(null);
  const [savingReadiness, setSavingReadiness] = useState(false);
  const [secretPin, setSecretPin] = useState("");
  const [secretNin, setSecretNin] = useState("");
  const [secretNssf, setSecretNssf] = useState("");
  const [secretMsg, setSecretMsg] = useState<string | null>(null);
  const [savingSecrets, setSavingSecrets] = useState(false);
  const [directive, setDirective] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "URGENT">("NORMAL");
  // Offboard & Gear Clearance state (V4 Wave 1)
  const [offboardKit, setOffboardKit] = useState<Record<string, boolean>>({});
  const [clearanceNotes, setClearanceNotes] = useState("");
  const [offboarding, setOffboarding] = useState(false);
  const [offboardSuccess, setOffboardSuccess] = useState(false);

  // Pay Statements state
  const [payStatements, setPayStatements] = useState<PayStatement[]>([]);
  const [editingStatement, setEditingStatement] = useState<Partial<PayStatement> | null>(null);

  // Leave state
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [commendations, setCommendations] = useState<GuardCommendation[]>([]);
  const [showQrBadge, setShowQrBadge] = useState(false);

  useEffect(() => {
    if (guard && tab === "Pay & Deductions") {
      listPayStatements(guard.id).then(setPayStatements);
    }
    if (guard && tab === "Leave & Medical") {
      listLeaveRequests().then(requests => setLeaveRequests(requests.filter(r => r.guardId === guard.id)));
    }
    if (guard) {
      listCommendationsForGuard(guard.id).then(setCommendations);
      setVettingStatus(guard.policeVettingStatus ?? "PENDING");
      setVettingExpiryDate(guard.vettingExpiryDate ?? "");
      setTrainingCompleted(Boolean(guard.trainingCompleted));
      setStandbyAvailable(Boolean(guard.standbyAvailable));
      setPersonalPhone(guard.personalPhone ?? "");
      setReadinessMsg(null);
      setSecretPin("");
      setSecretNin(guard.nin ?? "");
      setSecretNssf(guard.nssfNumber ?? "");
      setSecretMsg(null);
    }
  }, [guard, tab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !guard) return null;

  const vettingExpiry = guard.vettingExpiryDate ? new Date(guard.vettingExpiryDate) : null;
  const daysToExpiry = vettingExpiry
    ? Math.ceil((vettingExpiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;

  const expiryColor =
    daysToExpiry === null
      ? "text-slate-500"
      : daysToExpiry <= 7
      ? "text-red-600"
      : daysToExpiry <= 14
      ? "text-amber-600"
      : daysToExpiry <= 30
      ? "text-amber-500"
      : "text-emerald-600";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${guard.name} profile`}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-t-2xl p-4 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-3">
          <div>
            <h2 className="font-bold text-navy-950">{guard.name}</h2>
            <p className="text-xs text-slate-500">
              {guard.badgeForceId} • {guard.role} • {getCareerRankStep(guard.careerRank).label}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-600 text-xl leading-none">&times;</button>
        </div>

        <div className="mb-3">
          <button
            type="button"
            onClick={() => setShowQrBadge(true)}
            className="w-full rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 py-2 px-3 text-xs font-semibold hover:bg-emerald-100 transition min-h-[40px]"
          >
            Show Guard Verification QR Badge
          </button>
        </div>

        <div className="flex gap-2 mb-4 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap ${
                tab === t ? "bg-navy-900 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === "Today" && (
          <div className="space-y-3 text-sm">
            {commendations.length > 0 && (
              <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200 mb-2">
                <p className="text-xs font-bold text-amber-900 uppercase">⭐ Guard Commendation Summary</p>
                <p className="text-sm font-bold text-amber-950 mt-1">
                  Average Rating: {(commendations.reduce((acc, c) => acc + c.rating, 0) / commendations.length).toFixed(1)} / 5.0 ({commendations.length} ratings)
                </p>
              </div>
            )}
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Post:</span>
              <span className="font-medium">Assigned post (see roster)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Shift status:</span>
              <span className="font-medium">On duty</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Post-orders ack:</span>
              <span className="font-medium">—</span>
            </div>
            <div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  guard.role === "GUARD" ? "bg-slate-100 text-slate-800" : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {guard.role === "GUARD" ? "Unarmed" : "Armed"}
              </span>
            </div>
          </div>
        )}

        {tab === "Profile & Readiness" && (
          <div className="space-y-3 text-sm">
            <div><span className="text-slate-600">Force ID:</span> <span className="font-medium">{guard.badgeForceId}</span></div>
            <div><span className="text-slate-600">Personal / MoMo Phone:</span> <span className="font-medium">{guard.personalPhone || "—"}</span></div>
            <div><span className="text-slate-600">NIN:</span> <span className="font-medium">{mask(guard.nin)}</span></div>
            <div><span className="text-slate-600">NSSF:</span> <span className="font-medium">{mask(guard.nssfNumber)}</span></div>
            <div>
              <span className="text-slate-600">Police vetting:</span>{" "}
              <span className={`font-medium ${expiryColor}`}>
                {guard.policeVettingStatus ?? "PENDING"}
                {daysToExpiry !== null ? ` (${daysToExpiry}d)` : ""}
              </span>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
              <p className="text-[10px] font-bold uppercase text-slate-500">Vetting, Training &amp; Standby</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Police Vetting Status
                  <select
                    disabled={!canEditReadiness}
                    value={vettingStatus}
                    onChange={(e) => setVettingStatus(e.target.value as "VERIFIED" | "PENDING" | "EXPIRED")}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="VERIFIED">VERIFIED</option>
                    <option value="EXPIRED">EXPIRED</option>
                  </select>
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Vetting Expiry Date
                  <input
                    type="date"
                    disabled={!canEditReadiness}
                    value={vettingExpiryDate}
                    onChange={(e) => setVettingExpiryDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-semibold text-slate-600">
                Personal / MoMo Phone (077... / 070...)
                <input
                  type="tel"
                  disabled={!canEditReadiness}
                  value={personalPhone}
                  onChange={(e) => setPersonalPhone(e.target.value)}
                  placeholder="0770 123 456"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100"
                />
              </label>
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditReadiness}
                    checked={trainingCompleted}
                    onChange={(e) => setTrainingCompleted(e.target.checked)}
                    className="h-4 w-4 rounded text-emerald-600"
                  />
                  Training Completed
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditReadiness}
                    checked={standbyAvailable}
                    onChange={(e) => setStandbyAvailable(e.target.checked)}
                    className="h-4 w-4 rounded text-emerald-600"
                  />
                  Standby Available
                </label>
              </div>
              {canEditReadiness && (
                <button
                  type="button"
                  disabled={savingReadiness}
                  onClick={async () => {
                    setSavingReadiness(true);
                    setReadinessMsg(null);
      setSecretPin("");
      setSecretNin(guard.nin ?? "");
      setSecretNssf(guard.nssfNumber ?? "");
      setSecretMsg(null);
                    try {
                      const updated = await updateGuard(guard.id, {
                        policeVettingStatus: vettingStatus,
                        vettingExpiryDate: vettingExpiryDate || undefined,
                        trainingCompleted,
                        standbyAvailable,
                        personalPhone: personalPhone.trim() || undefined,
                      });
                      if (updated) onUpdated?.(updated);
                      void syncAll().catch(() => {});
                      setReadinessMsg("Saved & queued for sync.");
                    } catch (err) {
                      setReadinessMsg(err instanceof Error ? err.message : "Failed to save.");
                    } finally {
                      setSavingReadiness(false);
                    }
                  }}
                  className="w-full rounded-lg bg-navy-900 text-white py-2 text-xs font-semibold disabled:opacity-60 min-h-[38px]"
                >
                  {savingReadiness ? "Saving..." : "Save Vetting & Readiness"}
                </button>
              )}
              {readinessMsg && (
                <p className="text-[11px] font-semibold text-emerald-700">{readinessMsg}</p>
              )}
            </div>
            {canEditReadiness && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <p className="text-[10px] font-bold uppercase text-slate-500">Protected Secrets (PIN, NIN &amp; NSSF)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    New 4-Digit PIN
                    <input
                      type="password"
                      maxLength={4}
                      value={secretPin}
                      onChange={(e) => setSecretPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="••••"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    NIN
                    <input
                      type="text"
                      value={secretNin}
                      onChange={(e) => setSecretNin(e.target.value)}
                      placeholder="NIN"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    NSSF Number
                    <input
                      type="text"
                      value={secretNssf}
                      onChange={(e) => setSecretNssf(e.target.value)}
                      placeholder="NSSF"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={savingSecrets}
                  onClick={async () => {
                    if (secretPin && !/^\d{4}$/.test(secretPin)) {
                      setSecretMsg("PIN must be exactly 4 digits.");
                      return;
                    }
                    setSavingSecrets(true);
                    setSecretMsg(null);
                    try {
                      let pinHash: string | undefined;
                      let pinSalt: string | undefined;
                      if (secretPin) {
                        const hashed = await hashGuardPin(secretPin);
                        pinHash = hashed.pinHash;
                        pinSalt = hashed.pinSalt;
                      }
                      const res = await setGuardSecrets(guard.id, {
                        pinHash,
                        pinSalt,
                        nin: secretNin.trim() || undefined,
                        nssfNumber: secretNssf.trim() || undefined,
                      });
                      if (!res.ok) {
                        setSecretMsg(res.error ?? "Failed to update secrets.");
                        return;
                      }
                      const updated = await updateGuard(guard.id, {
                        ...(pinHash && pinSalt ? { pinHash, pinSalt } : {}),
                        nin: secretNin.trim() || undefined,
                        nssfNumber: secretNssf.trim() || undefined,
                      });
                      if (updated) onUpdated?.(updated);
                      setSecretPin("");
                      setSecretMsg("Secrets updated via secure server RPC.");
                    } catch (err) {
                      setSecretMsg(err instanceof Error ? err.message : "Failed to update secrets.");
                    } finally {
                      setSavingSecrets(false);
                    }
                  }}
                  className="w-full rounded-lg bg-slate-800 text-white py-2 text-xs font-semibold disabled:opacity-60 min-h-[38px]"
                >
                  {savingSecrets ? "Updating Secrets..." : "Save PIN / NIN / NSSF"}
                </button>
                {secretMsg && (
                  <p className="text-[11px] font-semibold text-emerald-700">{secretMsg}</p>
                )}
              </div>
            )}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-600">Career Rank</p>
                  <p className="text-sm font-bold text-navy-950">{getCareerRankStep(guard.careerRank).label}</p>
                </div>
                <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  {guard.completedDrillsCount ?? 0}/{MICRO_DRILLS.length} Drills
                </span>
              </div>
              {(() => {
                const badges = computeEarnedBadges(guard.completedDrillsCount ?? 0, commendations);
                if (badges.length === 0) {
                  return <p className="text-[11px] text-slate-500">No badges earned yet.</p>;
                }
                return (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {badges.map((b) => (
                      <span
                        key={b.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold"
                        title={b.description}
                      >
                        <span>{b.icon}</span>
                        <span>{b.label}</span>
                      </span>
                    ))}
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Issued kit</label>
              <div className="flex flex-wrap gap-2">
                {(guard.issuedKit || []).map((k) => (
                  <span key={k} className="bg-slate-50 px-2 py-1 rounded-lg border border-slate-100 text-[11px]">{k}</span>
                ))}
                {(guard.issuedKit || []).length === 0 && <span className="text-xs text-slate-600">None issued</span>}
              </div>
            </div>
          </div>
        )}

        {tab === "Deployment History" && (
          <div className="space-y-2 text-sm text-slate-500">
            <p>Recent shifts worked: —</p>
            <p>Attendance %: —</p>
            <p>Late reliefs: —</p>
            <p>Missed scans: —</p>
          </div>
        )}

        {tab === "Pay & Deductions" && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h4 className="text-sm font-bold text-navy-950 uppercase">Monthly Statements</h4>
              <button
                onClick={() => setEditingStatement({
                  id: createId(),
                  guardId: guard.id,
                  monthLabel: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
                  basePayUgx: 0,
                  overtimeUgx: 0,
                  allowancesUgx: 0,
                  advancesUgx: 0,
                  kitDeductionsUgx: 0,
                  netPayUgx: 0,
                })}
                className="bg-emerald-600 text-white text-[10px] font-bold px-2 py-1 rounded shadow-sm"
              >
                + New Statement
              </button>
            </div>

            {editingStatement && (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">Month</label>
                    <input
                      type="text"
                      value={editingStatement.monthLabel}
                      onChange={(e) => setEditingStatement({ ...editingStatement, monthLabel: e.target.value })}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">Base Pay (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.basePayUgx}
                      onChange={(e) => {
                        const base = parseInt(e.target.value) || 0;
                        const net = base + (editingStatement.overtimeUgx || 0) + (editingStatement.allowancesUgx || 0) - (editingStatement.advancesUgx || 0) - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, basePayUgx: base, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">Overtime (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.overtimeUgx}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        const net = (editingStatement.basePayUgx || 0) + val + (editingStatement.allowancesUgx || 0) - (editingStatement.advancesUgx || 0) - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, overtimeUgx: val, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">Allowances (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.allowancesUgx}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        const net = (editingStatement.basePayUgx || 0) + (editingStatement.overtimeUgx || 0) + val - (editingStatement.advancesUgx || 0) - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, allowancesUgx: val, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase text-rose-500">Advances (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.advancesUgx}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        const net = (editingStatement.basePayUgx || 0) + (editingStatement.overtimeUgx || 0) + (editingStatement.allowancesUgx || 0) - val - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, advancesUgx: val, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">NSSF (5%) (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.nssfEmployeeUgx}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        const net = (editingStatement.basePayUgx || 0) + (editingStatement.overtimeUgx || 0) + (editingStatement.allowancesUgx || 0) - val - (editingStatement.payeTaxUgx || 0) - (editingStatement.advancesUgx || 0) - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, nssfEmployeeUgx: val, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase">PAYE (UGX)</label>
                    <input
                      type="number"
                      value={editingStatement.payeTaxUgx}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        const net = (editingStatement.basePayUgx || 0) + (editingStatement.overtimeUgx || 0) + (editingStatement.allowancesUgx || 0) - (editingStatement.nssfEmployeeUgx || 0) - val - (editingStatement.advancesUgx || 0) - (editingStatement.kitDeductionsUgx || 0);
                        setEditingStatement({ ...editingStatement, payeTaxUgx: val, netPayUgx: net });
                      }}
                      className="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white"
                    />
                  </div>
                </div>
                <div className="pt-2 border-t flex justify-between items-center">
                   <div className="text-sm font-bold">
                     Net Pay: <span className="text-emerald-700">{editingStatement.netPayUgx?.toLocaleString()} UGX</span>
                   </div>
                   <div className="flex gap-2">
                     <button
                       onClick={() => setEditingStatement(null)}
                       className="text-[10px] text-slate-500 font-bold px-2 py-1"
                     >
                       Cancel
                     </button>
                     <button
                       onClick={async () => {
                         await savePayStatement(editingStatement as PayStatement);
                         setEditingStatement(null);
                         listPayStatements(guard.id).then(setPayStatements);
                       }}
                       className="bg-navy-900 text-white text-[10px] font-bold px-3 py-1 rounded shadow-sm"
                     >
                       Save Statement
                     </button>
                   </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {payStatements.length === 0 ? (
                <p className="text-xs text-slate-500 italic">No pay statements recorded.</p>
              ) : (
                payStatements.map((s) => (
                  <div key={s.id} className="p-3 bg-white border border-slate-100 rounded-xl flex justify-between items-center text-xs shadow-sm">
                    <div>
                      <p className="font-bold text-navy-900">{s.monthLabel}</p>
                      <p className="text-[10px] text-slate-500">Net: {s.netPayUgx.toLocaleString()} UGX</p>
                    </div>
                    <div className="text-right">
                      {s.acknowledgedAtUtc ? (
                        <span className="text-emerald-600 font-bold text-[10px]">✓ Acknowledged</span>
                      ) : (
                        <span className="text-amber-600 font-bold text-[10px]">Pending Acknowledgment</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "Leave & Medical" && (
          <div className="space-y-4">
            <h4 className="text-sm font-bold text-navy-950 uppercase">Leave & Medical History</h4>
            {leaveRequests.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No leave requests recorded.</p>
            ) : (
              <div className="space-y-2">
                {leaveRequests.map((r) => (
                  <div key={r.id} className="p-3 bg-white border border-slate-100 rounded-xl flex justify-between items-center text-xs shadow-sm">
                    <div>
                      <p className="font-bold text-navy-900">{r.leaveType}</p>
                      <p className="text-[10px] text-slate-500">{r.startDate} to {r.endDate}</p>
                    </div>
                    <div className="flex gap-2">
                      {r.status === 'PENDING' ? (
                        <>
                          <button
                            onClick={async () => {
                              await updateLeaveRequest(r.id, { status: 'APPROVED' });
                              listLeaveRequests().then(requests => setLeaveRequests(requests.filter(req => req.guardId === guard.id)));
                            }}
                            className="bg-emerald-600 text-white font-bold px-2 py-1 rounded"
                          >
                            Approve
                          </button>
                          <button
                            onClick={async () => {
                              await updateLeaveRequest(r.id, { status: 'REJECTED' });
                              listLeaveRequests().then(requests => setLeaveRequests(requests.filter(req => req.guardId === guard.id)));
                            }}
                            className="bg-rose-600 text-white font-bold px-2 py-1 rounded"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span className={`font-bold ${r.status === 'APPROVED' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {r.status}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "Directives & Conduct" && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-bold text-navy-950 mb-3 uppercase tracking-wider">Client Commendations & Props</h3>
              {commendations.length === 0 ? (
                <p className="text-xs text-slate-500 italic">No commendations on file.</p>
              ) : (
                <div className="space-y-3">
                  {commendations.map((c) => (
                    <div key={c.id} className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] font-black text-emerald-700 uppercase">{c.badgeTag}</span>
                        <div className="text-amber-400 text-[10px]">
                          {Array.from({ length: c.rating }).map((_, i) => <span key={i}>★</span>)}
                        </div>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">{c.comment}</p>
                      <p className="text-[10px] text-slate-600 mt-2">{new Date(c.createdAtUtc).toLocaleDateString()}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t pt-4">
              <h3 className="text-sm font-bold text-navy-950 mb-3 uppercase tracking-wider">Management Directives</h3>
              <textarea
                value={directive}
                onChange={(e) => setDirective(e.target.value)}
                placeholder="Issue a management directive (logged)..."
                className="w-full border border-slate-200 rounded-xl p-3 text-sm focus:border-navy-900 outline-none mb-3"
                rows={3}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    if (!directive.trim()) return;
                    logAuditEvent("DIRECTIVE_ISSUED", {
                      actor: guard.id,
                      meta: { directive: directive.trim(), priority },
                    });
                    setDirective("");
                    alert("Directive logged to audit trail.");
                  }}
                  className="flex-1 rounded-xl bg-navy-900 text-white py-2 text-xs font-semibold shadow-sm hover:bg-navy-800 transition"
                >
                  Log Management Directive
                </button>
                <button
                  onClick={() => setPriority(priority === "NORMAL" ? "URGENT" : "NORMAL")}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition border ${
                    priority === "URGENT" ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-slate-50 text-slate-600 border-slate-200"
                  }`}
                >
                  {priority}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "Offboard & Gear Clearance" && (
          <div className="space-y-3 text-sm">
            <h4 className="font-bold text-navy-950">Offboard Guard & Gear Clearance</h4>
            {offboardSuccess ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800 text-sm font-semibold">
                ✓ Offboarded. Gear cleared and PIN revoked — this guard can no longer sign in.
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-500">
                  Check off each issued item as it is returned, record final clearance
                  notes, then confirm offboarding. This immediately sets the guard inactive
                  and clears their PIN hash.
                </p>
                <div className="space-y-2">
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Issued Gear</label>
                  <div className="space-y-1">
                    {(guard.issuedKit || []).length === 0 ? (
                      <p className="text-xs text-slate-600">No kit issued.</p>
                    ) : (
                      (guard.issuedKit || []).map((item) => (
                        <label
                          key={item}
                          className="flex items-center gap-2 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 cursor-pointer min-h-[44px]"
                        >
                          <input
                            type="checkbox"
                            checked={!!offboardKit[item]}
                            onChange={(e) => setOffboardKit({ ...offboardKit, [item]: e.target.checked })}
                            className="rounded text-emerald-600 focus:ring-emerald-500 h-5 w-5"
                          />
                          <span className={`text-sm ${offboardKit[item] ? "text-emerald-600 line-through" : "text-slate-700"}`}>
                            {item}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Clearance Notes</label>
                  <textarea
                    value={clearanceNotes}
                    onChange={(e) => setClearanceNotes(e.target.value)}
                    placeholder="Final clearance notes (e.g. all kit returned, final shift completed)…"
                    className="w-full border border-slate-200 rounded-lg p-2 text-sm"
                    rows={3}
                  />
                </div>
                <div className="pt-2">
                  <button
                    onClick={async () => {
                      setOffboarding(true);
                      try {
                        await offboardGuard(guard.id, clearanceNotes.trim());
                        logAuditEvent("GUARD_OFFBOARD", {
                          actor: guard.id,
                          reason: clearanceNotes.trim(),
                          meta: { guardName: guard.name, badgeForceId: guard.badgeForceId, kit: guard.issuedKit },
                        });
                        setOffboarding(false);
                        setOffboardSuccess(true);
                      } catch {
                        setOffboarding(false);
                      }
                    }}
                    disabled={offboarding}
                    className="w-full rounded-lg bg-rose-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 hover:bg-rose-700 transition shadow-sm"
                  >
                    {offboarding ? "Offboarding…" : "Confirm Offboard & Revoke PIN"}
                  </button>
                  <p className="text-[10px] text-rose-600 mt-1">
                    ⚠️ This sets the guard inactive and immediately clears their PIN hash so they can no longer sign in.
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <GuardVerificationQrModal
        guard={guard}
        open={showQrBadge}
        onClose={() => setShowQrBadge(false)}
      />
    </div>
  );
}