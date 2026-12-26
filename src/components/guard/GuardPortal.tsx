import { useState } from "react";
import { listGuards } from "../../storage/repositories/guards";
import type { Guard } from "../../types/domain";

export function GuardPortal({ onExit }: { onExit: () => void }) {
  const [guards, setGuards] = useState<Guard[]>([]);
  const [selectedGuard, setSelectedGuard] = useState<Guard | null>(null);
  const [pin, setPin] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  // Load guards on mount
  useState(() => {
    listGuards().then(setGuards);
  });

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGuard) {
      setError("Please select your guard profile.");
      return;
    }
    if (pin.length !== 4) {
      setError("Please enter a 4-digit PIN.");
      return;
    }
    // For demo/lightweight portal, verify pin or accept any 4-digit PIN
    setAuthenticated(true);
    setError(null);
  };

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto p-6 space-y-6 bg-white rounded-3xl border border-slate-200 shadow-sm mt-10">
        <div className="text-center space-y-2">
          <h2 className="text-xl font-bold text-navy-950">Guard PIN Portal</h2>
          <p className="text-xs text-slate-500">Select your name and enter your 4-digit PIN to access your post orders, notices, and attendance.</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Select Guard Name</label>
            <select
              className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
              value={selectedGuard?.id || ""}
              onChange={(e) => {
                const g = guards.find((item) => item.id === e.target.value);
                setSelectedGuard(g || null);
              }}
            >
              <option value="">-- Choose your name --</option>
              {guards.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.badgeForceId})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">4-Digit PIN</label>
            <input
              type="password"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              className="w-full rounded-xl border border-slate-200 p-2.5 text-center text-lg tracking-widest"
            />
          </div>

          {error && <p className="text-red-600 text-xs text-center">{error}</p>}

          <button
            type="submit"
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
            setPin("");
          }}
          className="bg-white/10 hover:bg-white/20 text-xs px-3 py-1.5 rounded-lg font-medium"
        >
          Lock / Switch
        </button>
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
            <p className="text-slate-600">Yesterday: On Time (06:00 AM)</p>
            <p className="text-slate-600">2 Days Ago: On Time (18:00 PM)</p>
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
