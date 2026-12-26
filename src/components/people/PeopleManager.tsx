import { useEffect, useState } from "react";
import { listGuards, updateGuard } from "../../storage/repositories/guards";
import type { Guard } from "../../types/domain";
import { ScreenHeader } from "../ScreenHeader";
import { GuardProfileDrawer } from "./GuardProfileDrawer";
import { ManagementBriefings } from "./ManagementBriefings";

export function PeopleManager() {
  const [guards, setGuards] = useState<Guard[]>([]);
  const [filter, setFilter] = useState<"ALL" | "INCOMPLETE">("ALL");
  const [selectedGuard, setSelectedGuard] = useState<Guard | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  return (
    <div className="space-y-6">
      <ScreenHeader 
        title="People & Kit" 
        description="Compliance, Police Vetting & Equipment Issue."
      />

      <div className="flex gap-2">
        <button 
          onClick={() => setFilter("ALL")}
          className={`px-3 py-1 text-sm font-medium rounded-lg ${filter === "ALL" ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          All Staff
        </button>
        <button 
          onClick={() => setFilter("INCOMPLETE")}
          className={`px-3 py-1 text-sm font-medium rounded-lg ${filter === "INCOMPLETE" ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}`}
        >
          Incomplete File
        </button>
      </div>

      <div className="grid gap-4">
        {filteredGuards.map(guard => (
          <div key={guard.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm cursor-pointer" onClick={() => { setSelectedGuard(guard); setDrawerOpen(true); }}>
            <div className="flex justify-between items-start mb-3">
              <div>
                <h3 className="font-bold text-navy-950">{guard.name}</h3>
                <p className="text-xs text-slate-500">{guard.badgeForceId} • {guard.role}</p>
              </div>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${getVettingColor(guard.policeVettingStatus)}`}>
                {guard.policeVettingStatus}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">NIN</label>
                <input 
                  type="text" 
                  value={guard.nin || ""} 
                  onChange={(e) => updateGuard(guard.id, { nin: e.target.value }).then(loadGuards)}
                  className="w-full border-b border-slate-200 focus:border-emerald-500 outline-none py-0.5"
                  placeholder="Not set"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">NSSF</label>
                <input 
                  type="text" 
                  value={guard.nssfNumber || ""} 
                  onChange={(e) => updateGuard(guard.id, { nssfNumber: e.target.value }).then(loadGuards)}
                  className="w-full border-b border-slate-200 focus:border-emerald-500 outline-none py-0.5"
                  placeholder="Not set"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-2">Issued Kit</label>
              <div className="flex flex-wrap gap-2">
                {KIT_ITEMS.map(item => (
                  <label key={item} className="flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={(guard.issuedKit || []).includes(item)}
                      onChange={() => toggleKit(guard, item)}
                      className="rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-[11px] text-slate-700">{item}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>

      <ManagementBriefings />

      <GuardProfileDrawer guard={selectedGuard} open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
