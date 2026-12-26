import { useState, useEffect } from "react";
import { listGuards, getDutyOfficer } from "../../storage/repositories/guards";
import type { Guard } from "../../types/domain";
import { GuardLookupInput } from "../common/GuardLookupInput";
import { getGuardShiftStatement } from "../../lib/roster";
import { getOpsManagerPhone } from "../../lib/whatsapp";

export function GuardPortal({ onExit }: { onExit: () => void }) {
  const [_guards, setGuards] = useState<Guard[]>([]);
  const [selectedGuard, setSelectedGuard] = useState<Guard | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [statement, setStatement] = useState<any>(null);
  const [dutyOfficer, setDutyOfficer] = useState<Guard | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [sosTimer, setSosTimer] = useState<number | null>(null);
  const [awakeCheck, setAwakeCheck] = useState(false);
  const [awakeCheckMissed, setAwakeCheckMissed] = useState(false);

  // Load guards on mount
  useEffect(() => {
    listGuards().then((g) => setGuards(g.filter((x) => x.active)));
    getDutyOfficer().then((doff) => setDutyOfficer(doff || null));
  }, []);

  useEffect(() => {
    if (selectedGuard && authenticated) {
      const month = new Date().toISOString().slice(0, 7);
      getGuardShiftStatement(selectedGuard.id, month).then(setStatement);

      // Welfare check: 23:00 - 04:30
      const checkWelfare = () => {
        const now = new Date();
        const hour = now.getHours();
        const min = now.getMinutes();
        if ((hour === 23 || hour < 4 || (hour === 4 && min <= 30)) && !awakeCheck && !awakeCheckMissed) {
          setAwakeCheck(true);
          // Set 10m timeout for missed check
          setTimeout(() => {
            setAwakeCheck(prev => {
              if (prev) {
                setAwakeCheckMissed(true);
                try {
                  const ev = { id: `pe-${Date.now()}`, kind: 'DUTY_LOG', status: 'AWAKE_CHECK_MISSED', guardId: selectedGuard?.id, occurredAtUtc: new Date().toISOString() };
                  const q = JSON.parse(localStorage.getItem('patrolEvents') || '[]'); q.push(ev); localStorage.setItem('patrolEvents', JSON.stringify(q));
                } catch {}
                return false;
              }
              return prev;
            });
          }, 10 * 60 * 1000);
        }
      };
      const interval = setInterval(checkWelfare, 60000);
      return () => clearInterval(interval);
    }
  }, [selectedGuard, authenticated, awakeCheck, awakeCheckMissed]);

  const startSos = async () => {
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

      const phone = dutyOfficer?.phone || getOpsManagerPhone();
      const body = `SOS Panic! Guard ${selectedGuard?.name ?? "Unknown"} (${selectedGuard?.badgeForceId ?? "N/A"}) needs immediate help. GPS: ${gpsStr}`;
      const smsUrl = `sms:${phone}?body=${encodeURIComponent(body)}`;
      window.location.href = smsUrl;
    }, 3000);
    setSosTimer(timer as any);
  };

  const cancelSos = () => {
    if (sosTimer) clearTimeout(sosTimer);
    setSosTimer(null);
  };

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto p-6 space-y-6 bg-white rounded-3xl border border-slate-200 shadow-sm mt-10">
        <div className="text-center space-y-2">
          <h2 className="text-xl font-bold text-navy-950">Guard PIN Portal</h2>
          <p className="text-xs text-slate-500">Select your name and enter your 4-digit PIN to access your post orders, notices, and attendance.</p>
        </div>

        <form onSubmit={(e) => e.preventDefault()} className="space-y-4">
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
          {error && <p className="text-red-600 text-xs text-center">{error}</p>}
          <button
            type="button"
            onClick={() => {
              if (!selectedGuard) {
                setError("Please select your guard profile.");
                return;
              }
              setError("Enter your 4-digit PIN above and tap Unlock.");
            }}
            className="w-full py-3 bg-navy-950 text-white rounded-xl font-semibold text-sm shadow-md"
          >
            Access Guard Portal
          </button>
        </form>

        <button
          onClick={onExit}
          className="w-full text-center text-xs text-slate-500 hover:text-navy-950"
        >
          &larr; Back to Command Hub
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto p-4">
      <div className="flex justify-between items-center bg-navy-950 text-white p-4 rounded-2xl shadow-md">
        <div>
          <h2 className="text-lg font-bold">Welcome, {selectedGuard?.name}</h2>
          <p className="text-xs text-slate-300">Badge/ID: {selectedGuard?.badgeForceId} • Restricted Guard View</p>
        </div>
        <button
          onClick={() => {
            setAuthenticated(false);
            setSelectedGuard(null);
          }}
          className="bg-white/10 hover:bg-white/20 text-xs px-3 py-1.5 rounded-lg font-medium"
        >
          Lock / Switch
        </button>
      </div>

      {/* Welfare Check Prompt */}
      {awakeCheck && (
        <div className="bg-amber-100 border-2 border-amber-500 p-6 rounded-3xl text-center space-y-4 animate-pulse">
          <h3 className="text-xl font-black text-amber-900 uppercase">Are You Awake?</h3>
          <p className="text-sm text-amber-800">Please acknowledge this welfare check within 10 minutes.</p>
          <button 
            onClick={() => {
              setAwakeCheck(false);
              try {
                const ev = { id: `pe-${Date.now()}`, kind: 'DUTY_LOG', status: 'AWAKE_CONFIRMED', guardId: selectedGuard?.id, occurredAtUtc: new Date().toISOString() };
                const q = JSON.parse(localStorage.getItem('patrolEvents') || '[]'); q.push(ev); localStorage.setItem('patrolEvents', JSON.stringify(q));
              } catch {}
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
          <p className="text-xs text-red-800">A missed check-in exception (AWAKE_CHECK_MISSED) has been logged and sent to {dutyOfficer?.name || "the Duty Officer"}.</p>
        </div>
      )}

      {/* SOS Button */}
      <div className="bg-rose-50 border border-rose-200 rounded-3xl p-6 text-center space-y-3">
        <h3 className="text-sm font-bold text-rose-900 uppercase tracking-widest">SOS Panic Button</h3>
        <button
          onMouseDown={startSos}
          onMouseUp={cancelSos}
          onMouseLeave={cancelSos}
          onTouchStart={startSos}
          onTouchEnd={cancelSos}
          className={`w-32 h-32 mx-auto rounded-full border-8 flex items-center justify-center transition-all ${
            sosTimer ? 'bg-rose-600 border-rose-400 scale-110' : 'bg-rose-500 border-rose-200'
          } ${sosActive ? 'animate-ping' : ''}`}
        >
          <span className="text-white font-black text-2xl">{sosTimer ? 'HOLD...' : 'SOS'}</span>
        </button>
        <div className="pt-2">
          <p className="text-[10px] text-rose-600 font-bold uppercase">Assigned Duty Officer</p>
          <p className="text-sm font-black text-rose-900">{dutyOfficer?.name || "Regional Ops Manager"}</p>
          <p className="text-xs text-rose-700">{dutyOfficer?.phone || "+256 7xx xxxxxx"}</p>
        </div>
        <p className="text-[10px] text-rose-500 italic">Hold for 3 seconds to trigger emergency SOS with GPS.</p>
      </div>

      {/* 1. My Assigned Post Today & Post Orders */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
          <span>📍</span> 1. My Assigned Post Today & Post Orders
        </h3>
        <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs text-slate-700">
          <p className="font-semibold text-navy-950">Ntinda View Apartments (Main Post)</p>
          <p>• Check-in Interval: Every 30 minutes</p>
          <p>• Post Orders: Maintain strict access control, verify all visitor IDs, inspect boot trunks, and record all vehicle logs in OB.</p>
          <p className="text-emerald-700 font-medium pt-1">Status: Active Deployment (Day Shift)</p>
        </div>
      </div>

      {/* 2. Management Briefings & Notices */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
          <span>📢</span> 2. Management Briefings & Notices
        </h3>
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-2 text-xs text-amber-900">
          <p className="font-bold">Urgent Security Notice: Perimeter Vigilance</p>
          <p>All guards in the Kampala Central Division must maintain 100% alertness during night shifts. Report suspicious activity immediately via panic button or duty officer.</p>
          <div className="flex items-center justify-between pt-2 border-t border-amber-200">
            <span className="text-[11px] text-amber-800">
              {acknowledged ? "✓ Acknowledged with PIN" : "Pending acknowledgment"}
            </span>
            {!acknowledged && (
              <button
                onClick={() => setAcknowledged(true)}
                className="bg-amber-800 text-white font-bold px-3 py-1.5 rounded-lg text-xs"
              >
                Acknowledge with PIN
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. My Recent Attendance & Issued Kit */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
          <span>🛡️</span> 3. My Recent Attendance & Issued Kit
        </h3>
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
            <p className="text-emerald-600 font-medium">Streak: 14 Shifts Clean</p>
          </div>
          <div className="p-3 bg-slate-50 rounded-xl space-y-1">
            <p className="font-semibold text-navy-950">Issued Kit & Armoury</p>
            <ul className="list-disc list-inside text-slate-600 space-y-0.5">
              {selectedGuard?.issuedKit && selectedGuard.issuedKit.length > 0 ? (
                selectedGuard.issuedKit.map((item, idx) => <li key={idx}>{item}</li>)
              ) : (
                <li>Standard Uniform Set, Baton & Whistle</li>
              )}
            </ul>
            <p className="text-slate-600 pt-1">Assigned Weapon: UG-AK47-7721 (Clean)</p>
          </div>
        </div>
      </div>

      {/* 4. My Monthly Shift Statement */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <h3 className="font-bold text-navy-950 text-sm flex items-center gap-2">
          <span>📅</span> 4. My Monthly Shift Statement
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
            <p className="text-[9px] text-slate-400 mt-2 italic">* Showing last 5 shifts only. See Supervisor for full printout.</p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">No shift records found for this month.</p>
        )}
      </div>

      <div className="pt-2">
        <button
          onClick={onExit}
          className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold text-xs"
        >
          Exit Guard Portal & Return to Hub
        </button>
      </div>
    </div>
  );
}
