import { useEffect, useState } from "react";
import { listGuards, updateGuard, setGuardSecrets } from "../../storage/repositories/guards";
import type { Guard } from "../../types/domain";
import { ScreenHeader } from "../ScreenHeader";
import { GuardProfileDrawer } from "./GuardProfileDrawer";
import { ManagementBriefings } from "./ManagementBriefings";
import { CommandSeatsPanel } from "./CommandSeatsPanel";
import { hashGuardPin } from "../../lib/pin";
import { getAuthContext } from "../../lib/auth";
import { canAccessCommandSeats } from "../../lib/commandSeats";

export function PeopleManager() {
  const auth = getAuthContext();
  const canViewCommandSeats = canAccessCommandSeats(auth?.membership?.role);

  const [guards, setGuards] = useState<Guard[]>([]);
  const [filter, setFilter] = useState<"ALL" | "INCOMPLETE" | "SEATS">("ALL");
  const [selectedGuard, setSelectedGuard] = useState<Guard | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<{ guardId: string; text: string; isError: boolean } | null>(null);

  useEffect(() => {
    loadGuards();
  }, []);

  async function loadGuards() {
    const all = await listGuards();
    setGuards(all);
  }

  const filteredGuards = filter === "INCOMPLETE" 
    ? guards.filter(g => !g.nin || !g.nssfNumber || g.policeVettingStatus !== 'VERIFIED')
    : guards;

  const getVettingColor = (status: Guard['policeVettingStatus']) => {
    switch (status) {
      case 'VERIFIED': return 'bg-emerald-100 text-emerald-800';
      case 'PENDING': return 'bg-amber-100 text-amber-800';
      case 'EXPIRED': return 'bg-red-100 text-red-800';
      default: return 'bg-slate-100 text-slate-800';
    }
  };

  const KIT_ITEMS = ["Uniform x2", "Boots", "Baton", "Raincoat"];

  const toggleKit = async (guard: Guard, item: string) => {
    const kit = guard.issuedKit || [];
    const nextKit = kit.includes(item) 
      ? kit.filter(i => i !== item)
      : [...kit, item];
    
    await updateGuard(guard.id, { issuedKit: nextKit });
    loadGuards();
  };

  const setGuardPin = async (guard: Guard, pin: string) => {
    if (pin.length !== 4 || !/^\d{4}$/.test(pin)) return;
    const { pinSalt, pinHash } = await hashGuardPin(pin);
    await updateGuard(guard.id, { pinHash, pinSalt });
    const res = await setGuardSecrets(guard.id, { pinHash, pinSalt });
    if (!res.ok) {
      setPinFeedback({
        guardId: guard.id,
        text: `PIN save failed on server: ${res.error ?? "unknown error"}`,
        isError: true,
      });
    } else {
      setPinFeedback({ guardId: guard.id, text: "PIN updated.", isError: false });
    }
    loadGuards();
  };

  return (
    <div className="space-y-6">
      <ScreenHeader 
        title="People & Kit" 
        description="Compliance, Police Vetting & Equipment Issue."
      />

      <div className="flex flex-wrap gap-2">
        <button 
          onClick={() => setFilter("ALL")}
          className={`px-3 py-1 text-sm font-medium rounded-lg min-h-[44px] ${filter === "ALL" ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          All Staff
        </button>
        <button 
          onClick={() => setFilter("INCOMPLETE")}
          className={`px-3 py-1 text-sm font-medium rounded-lg min-h-[44px] ${filter === "INCOMPLETE" ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          Incomplete File
        </button>
        {canViewCommandSeats && (
          <button
            onClick={() => setFilter("SEATS")}
            className={`px-3 py-1 text-sm font-medium rounded-lg min-h-[44px] ${filter === "SEATS" ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}`}
          >
            Command Seats &amp; Roles
          </button>
        )}
      </div>

      {filter === "SEATS" && canViewCommandSeats ? (
        <CommandSeatsPanel />
      ) : (
        <>
          <div className="grid gap-4">
        {filteredGuards.map(guard => (
          <div key={guard.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <div 
              className="flex justify-between items-start mb-3 cursor-pointer" 
              onClick={() => { setSelectedGuard(guard); setDrawerOpen(true); }}
            >
              <div>
                <h3 className="font-bold text-navy-950">{guard.name}</h3>
                <p className="text-xs text-slate-500">
                  {guard.badgeForceId} • {guard.role}
                  {guard.specialization && (
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                      {guard.specialization}
                    </span>
                  )}
                </p>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${getVettingColor(guard.policeVettingStatus)}`}>
                {guard.policeVettingStatus}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4 mb-4 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">NIN</label>
                <input 
                  type="text" 
                  defaultValue={guard.nin || ""} 
                  onBlur={(e) => {
                    const nextNin = e.target.value.trim();
                    if (nextNin === (guard.nin ?? "")) return;
                    void (async () => {
                      await updateGuard(guard.id, { nin: nextNin || undefined });
                      await setGuardSecrets(guard.id, { nin: nextNin || undefined });
                      loadGuards();
                    })();
                  }}
                  className="w-full border-b border-slate-200 focus:border-emerald-500 outline-none py-2 min-h-[44px]"
                  placeholder="Not set"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">NSSF</label>
                <input 
                  type="text" 
                  defaultValue={guard.nssfNumber || ""} 
                  onBlur={(e) => {
                    const nextNssf = e.target.value.trim();
                    if (nextNssf === (guard.nssfNumber ?? "")) return;
                    void (async () => {
                      await updateGuard(guard.id, { nssfNumber: nextNssf || undefined });
                      await setGuardSecrets(guard.id, { nssfNumber: nextNssf || undefined });
                      loadGuards();
                    })();
                  }}
                  className="w-full border-b border-slate-200 focus:border-emerald-500 outline-none py-2 min-h-[44px]"
                  placeholder="Not set"
                />
              </div>
              <div>
                <label htmlFor={`spec-${guard.id}`} className="block text-slate-600 mb-1">Specialization</label>
                <select
                  id={`spec-${guard.id}`}
                  aria-label={`Specialization for ${guard.name}`}
                  value={guard.specialization || 'UNARMED'}
                  onChange={(e) => updateGuard(guard.id, { specialization: e.target.value as any }).then(loadGuards)}
                  className="w-full border-b border-slate-200 focus:border-emerald-500 outline-none py-2 min-h-[44px] bg-transparent"
                >
                  <option value="UNARMED">Unarmed</option>
                  <option value="ARMED">Armed</option>
                  <option value="K9_HANDLER">K9 Handler</option>
                  <option value="VIP_CPO">VIP CPO</option>
                  <option value="ESCORT_CIT">Escort CIT</option>
                  <option value="EVENT_STEWARD">Event Steward</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-2">Issued Kit</label>
              <div className="flex flex-wrap gap-2 mb-4">
                {KIT_ITEMS.map(item => (
                  <label key={item} className="flex items-center gap-1.5 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 cursor-pointer min-h-[44px]">
                    <input 
                      type="checkbox" 
                      checked={(guard.issuedKit || []).includes(item)}
                      onChange={() => toggleKit(guard, item)}
                      className="rounded text-emerald-600 focus:ring-emerald-500 h-5 w-5"
                    />
                    <span className="text-sm text-slate-700">{item}</span>
                  </label>
                ))}
              </div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Set 4-Digit PIN</label>
              <input
                type="password"
                maxLength={4}
                placeholder="****"
                aria-label={`Set 4-digit PIN for ${guard.name}`}
                className="w-full border-b border-slate-300 text-center font-mono py-2 min-h-[44px] text-lg"
                onBlur={(e) => {
                  if (e.target.value.length === 4) {
                    void setGuardPin(guard, e.target.value);
                    e.target.value = "";
                  }
                }}
              />
              {pinFeedback?.guardId === guard.id && (
                <p role="alert" className={`mt-1 text-xs font-semibold ${pinFeedback.isError ? "text-red-700" : "text-emerald-700"}`}>
                  {pinFeedback.text}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

          <ManagementBriefings />

          <GuardProfileDrawer
            guard={selectedGuard}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onUpdated={(updated) => {
              setSelectedGuard(updated);
              void loadGuards();
            }}
          />
        </>
      )}
    </div>
  );
}
