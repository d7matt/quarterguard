import { useEffect, useState } from "react";
import { listGuards } from "../../storage/repositories/guards";
import { listSites } from "../../storage/repositories/sites";
import { createArmouryLog, listArmouryLogs } from "../../storage/repositories/armoury";
import type { Guard, Site, ArmouryLog } from "../../types/domain";
import { ScreenHeader } from "../ScreenHeader";
import { nowIso } from "../../lib/id";
import { GuardLookupInput } from "../common/GuardLookupInput";
import { createNotification } from "../../storage/repositories/publishedEvents";

const FIELD_CLASS =
  "w-full min-w-0 box-border rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-500 min-h-[48px] focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-1 focus:ring-offset-slate-900";

const LABEL_CLASS = "mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-emerald-200";

export function ArmouryLedger() {
  const [guards, setGuards] = useState<Guard[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [logs, setLogs] = useState<ArmouryLog[]>([]);
  
  const [selectedGuardId, setSelectedGuardId] = useState("");
  const [verifiedGuardId, setVerifiedGuardId] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [serial, setSerial] = useState("");
  const [rounds, setRounds] = useState(10);

  // Report Lost / Stolen Asset state
  const [reportingLost, setReportingLost] = useState(false);
  const [lostSerial, setLostSerial] = useState("");
  const [policeCaseRef, setPoliceCaseRef] = useState("");
  const [lostConditionPhoto, setLostConditionPhoto] = useState<string | undefined>(undefined);
  const [lostError, setLostError] = useState<string | null>(null);
  const [lostSuccess, setLostSuccess] = useState(false);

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
    if (!selectedGuardId || !selectedSiteId || !serial) {
      alert("Please fill all fields including Guard and Firearm Serial.");
      return;
    }
    // Guard 4-digit PIN must be verified against pinSalt/pinHash before unlocking.
    if (!selectedGuardId || verifiedGuardId !== selectedGuardId) {
      alert("Please verify the Guard's 4-digit PIN before issuing.");
      return;
    }

    // M4: Derive latest record per weaponSerial
    const logs = await listArmouryLogs();
    const latestMap = new Map<string, ArmouryLog>();
    for (const entry of logs) {
      const prev = latestMap.get(entry.weaponSerial.trim().toLowerCase());
      if (!prev || new Date(entry.issuedAtUtc).getTime() >= new Date(prev.issuedAtUtc).getTime()) {
        latestMap.set(entry.weaponSerial.trim().toLowerCase(), entry);
      }
    }
    const latestEntry = latestMap.get(serial.trim().toLowerCase());
    if (latestEntry) {
      if (latestEntry.status === 'ISSUED' || latestEntry.status === 'OVERDUE') {
        alert(`Weapon ${serial} is currently ISSUED and must be returned first`);
        return;
      }
      if (latestEntry.assetLocked) {
        alert(`Weapon ${serial} is LOCKED (Lost/Stolen) and cannot be reissued`);
        return;
      }
    }

    await createArmouryLog({
      guardId: selectedGuardId,
      siteId: selectedSiteId,
      weaponSerial: serial.trim(),
      roundsIssued: rounds,
      issuedAtUtc: nowIso(),
      status: 'ISSUED',
      conditionPhotoDataUrl: undefined,
    });

    setSerial("");
    setVerifiedGuardId("");
    loadData();
  }

  async function handleReturn(log: ArmouryLog, returnedRounds: number) {
    if (!Number.isInteger(returnedRounds) || returnedRounds < 0) {
      alert("Please enter a valid non-negative integer for returned rounds.");
      return;
    }
    const status = returnedRounds === log.roundsIssued ? 'RETURNED' : 'DISCREPANCY';
    await createArmouryLog({
      guardId: log.guardId,
      siteId: log.siteId,
      weaponSerial: log.weaponSerial,
      roundsIssued: log.roundsIssued,
      issuedAtUtc: nowIso(),
      roundsReturned: returnedRounds,
      returnedAtUtc: nowIso(),
      status,
      assetLocked: log.assetLocked,
      policeCaseRef: log.policeCaseRef,
      notes: status === 'DISCREPANCY'
        ? `Returned ${returnedRounds} instead of ${log.roundsIssued} (ref ${log.id})`
        : `Returned in full (ref ${log.id})`,
    });
    loadData();
  }

  function handleConditionPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setLostConditionPhoto(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  }

  async function handleReportLostStolen() {
    if (!lostSerial.trim() || !policeCaseRef.trim()) {
      setLostError("Serial number and Police/OB case reference are both required.");
      return;
    }
    // M6: Derive active weapon status from the latest armoury_logs row per weaponSerial.
    const logs = await listArmouryLogs();
    const latestMap = new Map<string, ArmouryLog>();
    for (const entry of logs) {
      const prev = latestMap.get(entry.weaponSerial);
      if (!prev || new Date(entry.issuedAtUtc).getTime() >= new Date(prev.issuedAtUtc).getTime()) {
        latestMap.set(entry.weaponSerial, entry);
      }
    }
    const latest = latestMap.get(lostSerial.trim());
    const target = latest && (latest.status === 'ISSUED' || latest.status === 'OVERDUE') ? latest : undefined;
    if (!target) {
      setLostError("No issued asset found with that serial number.");
      return;
    }
    try {
      setReportingLost(true);
      setLostError(null);
      await createArmouryLog({
        guardId: target.guardId,
        siteId: target.siteId,
        weaponSerial: target.weaponSerial,
        roundsIssued: target.roundsIssued,
        issuedAtUtc: nowIso(),
        status: target.status,
        assetLocked: true,
        policeCaseRef: policeCaseRef.trim(),
        conditionPhotoDataUrl: lostConditionPhoto,
        notes: `REPORTED LOST/STOLEN — Police/OB Case: ${policeCaseRef.trim()}. Serial locked. (ref ${target.id})`,
      });
      setLostSuccess(true);
      loadData();
      // High-priority Director alert (notification).
      await createNotification({
        clientId: "director-alerts",
        title: "🚨 ASSET LOCKED — Lost / Stolen Weapon",
        message: `Serial ${lostSerial.trim()} reported lost/stolen at site ${target.siteId}. Police/OB: ${policeCaseRef.trim()}. Requires Director review.`,
      });
    } catch (err: unknown) {
      setLostError(err instanceof Error ? err.message : "Failed to lock asset.");
    } finally {
      setReportingLost(false);
    }
  }

  // Append-only ledger: only the latest row per weaponSerial determines whether it is currently out.
  const latestBySerial = new Map<string, ArmouryLog>();
  for (const log of logs) {
    const prev = latestBySerial.get(log.weaponSerial);
    if (!prev || new Date(log.issuedAtUtc).getTime() >= new Date(prev.issuedAtUtc).getTime()) {
      latestBySerial.set(log.weaponSerial, log);
    }
  }
  const activeLogs = Array.from(latestBySerial.values())
    .filter(l => l.status === 'ISSUED' || l.status === 'OVERDUE')
    .map(log => {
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
          <div className="bg-white p-4 rounded-2xl">
            <GuardLookupInput
              label="Guard"
              requirePin
              value={selectedGuardId || null}
              onAuthenticate={(guardId) => {
                setSelectedGuardId(guardId);
                setVerifiedGuardId(guardId);
              }}
              onChange={(guardId) => {
                setSelectedGuardId(guardId ?? "");
                // Picking a different guard invalidates the PIN until re-verified.
                // Picking the same guard keeps the PIN verified (do not clear here;
                // GuardLookupInput calls onChange right after onAuthenticate).
                if (guardId === null || guardId !== verifiedGuardId) {
                  setVerifiedGuardId("");
                }
              }}
            />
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

          <div className="flex gap-2">
             {!selectedGuardId || verifiedGuardId !== selectedGuardId ? (
              <p className="text-[10px] text-red-600 mt-2 leading-none">Enter Guard PIN above and tap Unlock guard.</p>
            ) : (
              <p className="text-[10px] text-emerald-600 mt-2 leading-none">Guard PIN verified — ready to issue.</p>
            )}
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

      {/* Report Lost / Stolen Asset Card */}
      <div className="bg-rose-900 text-white p-4 sm:p-6 rounded-3xl shadow-xl space-y-4">
        <h3 className="text-base sm:text-lg font-bold">Report Lost / Stolen Asset</h3>
        <p className="text-xs text-rose-200">
          Locks the serial number with an ASSET LOCKED — POLICE CASE banner. Requires Police/OB reference and triggers a high-priority Director alert.
        </p>

        {lostError && <div className="p-3 rounded-xl bg-rose-800 text-white text-xs font-semibold">{lostError}</div>}
        {lostSuccess && <div className="p-3 rounded-xl bg-emerald-800 text-white text-xs font-semibold">Asset locked and Director notified successfully!</div>}

        <div className="space-y-3">
          <div>
            <label className="block text-[0.6875rem] font-semibold uppercase tracking-wide text-rose-200 mb-1">Firearm Serial Number</label>
            <input
              type="text"
              placeholder="e.g. UG-AK47-7721"
              value={lostSerial}
              onChange={(e) => setLostSerial(e.target.value)}
              className="w-full rounded-xl border border-rose-700 bg-rose-800 p-3 text-white placeholder-rose-300 focus:outline-none focus:ring-2 focus:ring-white"
            />
          </div>
          <div>
            <label className="block text-[0.6875rem] font-semibold uppercase tracking-wide text-rose-200 mb-1">Police / OB Case Reference</label>
            <input
              type="text"
              placeholder="e.g. OB 88/25/12/2026"
              value={policeCaseRef}
              onChange={(e) => setPoliceCaseRef(e.target.value)}
              className="w-full rounded-xl border border-rose-700 bg-rose-800 p-3 text-white placeholder-rose-300 focus:outline-none focus:ring-2 focus:ring-white"
            />
          </div>
          <div>
            <label className="block text-[0.6875rem] font-semibold uppercase tracking-wide text-rose-200 mb-1">Condition Photo (optional)</label>
            <input type="file" accept="image/*" onChange={handleConditionPhotoUpload} className="text-xs text-rose-200" />
          </div>
          <button
            type="button"
            onClick={handleReportLostStolen}
            disabled={reportingLost}
            className="w-full rounded-xl bg-white px-4 py-3 text-sm sm:text-base font-bold text-rose-950 shadow-sm hover:bg-rose-50 transition disabled:opacity-50"
          >
            {reportingLost ? "Locking Asset..." : "Report Lost / Stolen Asset & Trigger Director Alert"}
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
              <div key={log.id} className={`bg-white border rounded-2xl p-4 flex justify-between items-center shadow-sm ${log.assetLocked ? "border-2 border-red-500 bg-red-50" : "border-slate-200"}`}>
                <div>
                  {log.assetLocked && (
                    <div className="mb-1 inline-flex items-center gap-1 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase">
                      🚨 ASSET LOCKED — POLICE CASE: {log.policeCaseRef || "OB"}
                    </div>
                  )}
                  <div className="font-bold text-navy-950">{guard?.name || 'Unknown'}</div>
                  <div className="text-xs text-slate-500">{site?.name} • {log.weaponSerial} • {log.roundsIssued} Rounds</div>
                  <div className="text-[10px] text-slate-600 mt-1">Issued: {new Date(log.issuedAtUtc).toLocaleTimeString()}</div>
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
          {activeLogs.length === 0 && <div className="text-center py-8 text-slate-600 text-sm italic">No weapons currently issued.</div>}
        </div>
      </div>
    </div>
  );
}
