import { useEffect, useState } from "react";
import { listGuards } from "../../storage/repositories/guards";
import { listSites } from "../../storage/repositories/sites";
import { createArmouryLog, listArmouryLogs, updateArmouryLog } from "../../storage/repositories/armoury";
import type { Guard, Site, ArmouryLog } from "../../types/domain";
import { ScreenHeader } from "../ScreenHeader";
import { nowIso } from "../../lib/id";

const FIELD_CLASS =
  "w-full min-w-0 box-border rounded-xl border border-emerald-700 bg-emerald-800 p-3 text-white placeholder-emerald-300 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-1 focus:ring-offset-emerald-900";

const LABEL_CLASS = "mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-emerald-200";

export function ArmouryLedger() {
  const [guards, setGuards] = useState<Guard[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<ArmouryLog[]>([]);
  
  const [selectedGuardId, setSelectedGuardId] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [serial, setSerial] = useState("");
  const [rounds, setRounds] = useState(10);
  const [pin, setPin] = useState("");

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    const [g, s, l] = await Promise.all([listGuards(), listSites(), listArmouryLogs()]);
    setGuards(g.filter(x => x.active));
    setSites(s.filter(x => x.active));
    setLogs(l);
  }

  async function handleIssue() {
    if (!selectedGuardId || !selectedSiteId || !serial || !pin) {
      alert("Please fill all fields including Guard PIN.");
      return;
    }
    // PIN verification would go here (demo mode: any 4 digits)
    if (pin.length !== 4) {
      alert("Invalid Guard PIN.");
      return;
    }

    await createArmouryLog({
      guardId: selectedGuardId,
      siteId: selectedSiteId,
      weaponSerial: serial,
      roundsIssued: rounds,
      issuedAtUtc: nowIso(),
      status: 'ISSUED'
    });

    setPin("");
    setSerial("");
    loadData();
  }

  async function handleReturn(log: ArmouryLog, returnedRounds: number) {
    const status = returnedRounds === log.roundsIssued ? 'RETURNED' : 'DISCREPANCY';
    await updateArmouryLog(log.id, {
      roundsReturned: returnedRounds,
      returnedAtUtc: nowIso(),
      status,
      notes: status === 'DISCREPANCY' ? `Returned ${returnedRounds} instead of ${log.roundsIssued}` : undefined
    });
    loadData();
  }

  const activeLogs = logs.filter(l => l.status === 'ISSUED' || l.status === 'OVERDUE').map(log => {
    // Auto-flag OVERDUE if past 07:00 local time
    const now = new Date();
    const isPast0700 = now.getHours() >= 7;
    if (log.status === 'ISSUED' && isPast0700) {
      return { ...log, status: 'OVERDUE' as const };
    }
    return log;
  });

  return (
    <div className="space-y-8">
      <ScreenHeader 
        title="Armoury Ledger" 
        description="Daily Firearm Issue & Return (Fast 16:30/05:30)."
      />

      <div className="bg-emerald-900 text-white p-4 sm:p-6 rounded-3xl shadow-xl">
        <h3 className="text-base sm:text-lg font-bold mb-4">Issue Weapon (16:30 Shift)</h3>
        <div className="space-y-4">
          <div>
            <label className={LABEL_CLASS} htmlFor="armoury-guard">Guard</label>
            <select
              id="armoury-guard"
              value={selectedGuardId}
              onChange={e => setSelectedGuardId(e.target.value)}
              className={FIELD_CLASS}
            >
              <option value="">Select Guard...</option>
              {guards.map(g => <option key={g.id} value={g.id}>{g.name} ({g.badgeForceId})</option>)}
            </select>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="armoury-site">Site</label>
            <select
              id="armoury-site"
              value={selectedSiteId}
              onChange={e => setSelectedSiteId(e.target.value)}
              className={FIELD_CLASS}
            >
              <option value="">Select Site...</option>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLASS} htmlFor="armoury-serial">Firearm Serial</label>
              <input
                id="armoury-serial"
                type="text"
                placeholder="e.g. UG-AK47-7721"
                value={serial}
                onChange={e => setSerial(e.target.value)}
                className={FIELD_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor="armoury-rounds">Rounds</label>
              <input
                id="armoury-rounds"
                type="number"
                min={0}
                inputMode="numeric"
                placeholder="e.g. 10"
                value={rounds}
                onChange={e => setRounds(parseInt(e.target.value, 10) || 0)}
                className={FIELD_CLASS}
              />
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="armoury-pin">Guard 4-digit PIN</label>
            <input
              id="armoury-pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              placeholder="0000"
              autoComplete="off"
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
              className={FIELD_CLASS}
            />
          </div>

          <button
            type="button"
            onClick={handleIssue}
            className="w-full min-w-0 box-border rounded-xl bg-white px-4 py-3 text-sm sm:text-base font-bold text-emerald-950 shadow-sm active:scale-[0.99] transition-transform focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-1 focus:ring-offset-emerald-900"
          >
            Log Weapon Issue
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="font-bold text-navy-950 flex justify-between items-center">
          Active Issues (In Field)
          <span className="bg-amber-100 text-amber-800 text-xs px-2 py-1 rounded-full">{activeLogs.length} Out</span>
        </h3>
        
        <div className="grid gap-3">
          {activeLogs.map(log => {
            const guard = guards.find(g => g.id === log.guardId);
            const site = sites.find(s => s.id === log.siteId);
            return (
              <div key={log.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex justify-between items-center shadow-sm">
                <div>
                  <div className="font-bold text-navy-950">{guard?.name || 'Unknown'}</div>
                  <div className="text-xs text-slate-500">{site?.name} • {log.weaponSerial} • {log.roundsIssued} Rounds</div>
                  <div className="text-[10px] text-slate-400 mt-1">Issued: {new Date(log.issuedAtUtc).toLocaleTimeString()}</div>
                </div>
                <button 
                  onClick={() => {
                    const count = prompt("Enter returned rounds:", log.roundsIssued.toString());
                    if (count !== null) handleReturn(log, parseInt(count));
                  }}
                  className="bg-navy-900 text-white text-xs font-bold px-4 py-2 rounded-xl"
                >
                  Log 05:30 Return
                </button>
              </div>
            );
          })}
          {activeLogs.length === 0 && <div className="text-center py-8 text-slate-400 text-sm italic">No weapons currently issued.</div>}
        </div>
      </div>
    </div>
  );
}
