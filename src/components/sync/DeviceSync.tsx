import { useEffect, useState } from "react";
import { listSites, listGuards, resetAll, seedExecutiveDemo, getDatabase } from "../../storage/dataService";
import { getAuthContext, isSupabaseAuthenticated } from "../../lib/auth";
import { supabase, isCloudConfigured } from "../../lib/supabase";
import { createId } from "../../lib/id";
import { listPinnedDevices, pinDeviceKey, parseApEnrol, exportAskariSetup, serializeAskariSetup, generateDeviceKeypair, loadDeviceMetadata, saveDeviceMetadata, deserializeAskariSetup } from "../../lib/enrolment";
import { shiftExportFilename } from "../../lib/shiftExport";
import { mergeShiftFiles } from "../../lib/shiftMerge";
import { genesisHash } from "../../lib/hash";
import { renderQrDataUrl } from "../../lib/qr";
import {
  getOpsManagerPhone,
  getCommandCenterPhone2,
  getCommandCenterPhone3,
  setCommandCenterPhones,
} from "../../lib/whatsapp";
import type { Site, Guard, Region, Zone } from "../../types/domain";

export function DeviceSync() {
  const [mode, setMode] = useState<"manager" | "supervisor">("manager");
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [pinned, setPinned] = useState<any[]>([]);
  const [apEnrolInput, setApEnrolInput] = useState("");
  const [mergeResult, setMergeResult] = useState<any>(null);
  const [deviceMeta, setDeviceMeta] = useState<any>(null);
  const [enrolQrUrl, setEnrolQrUrl] = useState("");
  const [privateKey, setPrivateKey] = useState<CryptoKey | null>(null);
  const [companyId, setCompanyId] = useState("comp-demo");
  const [companyName, setCompanyName] = useState("QuarterGuard Demo");
  const [opsManagerPhone, setOpsManagerPhoneLocal] = useState(getOpsManagerPhone());
  const [commandCenterPhone2, setCommandCenterPhone2Local] = useState(getCommandCenterPhone2());
  const [commandCenterPhone3, setCommandCenterPhone3Local] = useState(getCommandCenterPhone3());
  const [regions, setRegions] = useState<Region[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [newRegionName, setNewRegionName] = useState("");
  const [newZoneName, setNewZoneName] = useState("");
  const [newZoneRegionId, setNewZoneRegionId] = useState("");
  const [routingSavedMsg, setRoutingSavedMsg] = useState<string | null>(null);

  const authRole = getAuthContext()?.membership?.role;
  const canEditCommandCenter =
    !isSupabaseAuthenticated() || authRole === "DIRECTOR" || authRole === "REGIONAL_MANAGER";

  useEffect(() => {
    (async () => {
      const db = await getDatabase();
      const [s, g, regs, zns] = await Promise.all([
        listSites(),
        listGuards(),
        db.regions.toArray(),
        db.zones.toArray(),
      ]);
      setSites(s);
      setGuards(g);
      setRegions(regs);
      setZones(zns);
      if (regs.length > 0) setNewZoneRegionId((prev) => prev || regs[0].id);
      setPinned(await listPinnedDevices());
      const meta = await loadDeviceMetadata();
      if (meta) setDeviceMeta(meta);
    })();
  }, []);

  async function handleSaveCommandCenterSettings() {
    setRoutingSavedMsg(null);
    const savedLocal = setCommandCenterPhones({
      dutyOfficerPhone: opsManagerPhone,
      commandCenterPhone2,
      commandCenterPhone3,
    });
    if (!savedLocal) {
      alert("One or more phone numbers look invalid. Use format like +2567xxxxxxxx (at least 8 digits).");
      return;
    }

    // Best-effort cloud update for Director / Regional Manager when online.
    const ctx = getAuthContext();
    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && ctx?.membership?.companyId) {
      try {
        await supabase
          .from("companies")
          .update({
            duty_officer_phone: opsManagerPhone.trim() || null,
            command_center_phone_2: commandCenterPhone2.trim() || null,
            command_center_phone_3: commandCenterPhone3.trim() || null,
          })
          .eq("id", ctx.membership.companyId);
      } catch {
        // Non-fatal if remote columns are not yet migrated.
      }
    }
    setRoutingSavedMsg("Command Center #1–#3 numbers saved.");
  }

  async function handleSaveRegionManager(reg: Region) {
    const db = await getDatabase();
    const updated: Region = { ...reg, updatedAt: new Date().toISOString() };
    await db.regions.put(updated);
    setRegions((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setRoutingSavedMsg(`Saved Regional Manager for ${reg.name}.`);
  }

  async function handleAddRegion() {
    const name = newRegionName.trim();
    if (!name) return;
    const db = await getDatabase();
    const activeCompanyId = getAuthContext()?.membership?.companyId ?? companyId;
    const created: Region = {
      id: createId(),
      companyId: activeCompanyId,
      name,
      regionalManagerName: "",
      regionalManagerPhone: "",
      updatedAt: new Date().toISOString(),
    };
    await db.regions.put(created);
    setRegions((prev) => [...prev, created]);
    setNewZoneRegionId((prev) => prev || created.id);
    setNewRegionName("");
  }

  async function handleSaveZoneManager(z: Zone) {
    const db = await getDatabase();
    const updated: Zone = { ...z, updatedAt: new Date().toISOString() };
    await db.zones.put(updated);
    setZones((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setRoutingSavedMsg(`Saved Division/District Manager for ${z.name}.`);
  }

  async function handleAddZone() {
    const name = newZoneName.trim();
    if (!name || !newZoneRegionId) return;
    const db = await getDatabase();
    const activeCompanyId = getAuthContext()?.membership?.companyId ?? companyId;
    const created: Zone = {
      id: createId(),
      companyId: activeCompanyId,
      regionId: newZoneRegionId,
      name,
      managerName: "",
      managerPhone: "",
      updatedAt: new Date().toISOString(),
    };
    await db.zones.put(created);
    setZones((prev) => [...prev, created]);
    setNewZoneName("");
  }

  function handleExportSetup() {
    const data = exportAskariSetup(companyName, companyId, sites, guards);
    const blob = new Blob([serializeAskariSetup(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zamu_setup.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePinKey() {
    const parsed = parseApEnrol(apEnrolInput);
    if (!parsed) { alert("Invalid APENROL payload."); return; }
    await pinDeviceKey(parsed.deviceId, companyId, parsed.publicKeyB64);
    setPinned(await listPinnedDevices());
    setApEnrolInput("");
    alert(`Pinned device ${parsed.deviceId}`);
  }

  async function handleMergeFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    const parsedFiles: { fileName: string; data: any }[] = [];
    for (const f of Array.from(files)) {
      const text = await f.text();
      const { parseShiftExport } = await import("../../lib/shiftExport");
      const parsed = parseShiftExport(text);
      if (parsed.ok) parsedFiles.push({ fileName: f.name, data: parsed.data });
    }
    const pinnedMap = new Map(pinned.map((p: any) => [p.deviceId, p.publicKeyB64]));
    const sitesMap = new Map(sites.map((s) => [s.id, s]));
    const summary = await mergeShiftFiles(
      parsedFiles,
      pinnedMap,
      [],
      sitesMap,
      (did: string) => genesisHash(companyId, did),
    );
    setMergeResult(summary);
  }

  async function handleImportSetup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = deserializeAskariSetup(text);
    if (!parsed.ok) { alert(parsed.errors.join("\n")); return; }
    const { publicKeyB64, privateKeyRef } = await generateDeviceKeypair();
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    setPrivateKey(kp.privateKey);
    const meta = {
      deviceId: crypto.randomUUID(),
      installedAt: new Date().toISOString(),
      companyId: parsed.data.companyId,
      label: "Supervisor device",
      publicKeyB64,
      appVersion: "0.1.0",
      privateKeyRef,
    };
    await saveDeviceMetadata(meta as any);
    setDeviceMeta(meta);
    setCompanyId(parsed.data.companyId);
    setCompanyName(parsed.data.companyName);
    const qrUrl = await renderQrDataUrl(`APENROL|${meta.deviceId}|${publicKeyB64}`);
    setEnrolQrUrl(qrUrl);
  }

  async function handleSendNightLog() {
    if (!deviceMeta || !privateKey) { alert("Import setup first."); return; }
    const events: any[] = [];
    const { buildShiftExport } = await import("../../lib/shiftExport");
    const file = await buildShiftExport(events, deviceMeta.deviceId, deviceMeta.companyId, new Date().toISOString().slice(0, 10), await genesisHash(deviceMeta.companyId, deviceMeta.deviceId), privateKey);
    const json = JSON.stringify(file, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = shiftExportFilename(deviceMeta.deviceId, new Date().toISOString().slice(0, 10));
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button onClick={() => setMode("manager")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border ${mode === "manager" ? "bg-navy-900 text-white" : "border-slate-300"}`}>Manager</button>
        <button onClick={() => setMode("supervisor")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border ${mode === "supervisor" ? "bg-navy-900 text-white" : "border-slate-300"}`}>Supervisor</button>
      </div>

      {mode === "manager" && (
        <div className="space-y-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <p className="font-semibold text-navy-950">Command Center Contact Settings (3-Number Routing)</p>
              <p className="text-xs text-slate-500">
                SOS, missed welfare checks, and critical exceptions route to Command Center #1 by default, with CC to the site&apos;s Division/District and Regional Managers.
              </p>
            </div>
            {!canEditCommandCenter && (
              <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                View only: only Directors or Regional Managers can update Command Center routing numbers.
              </p>
            )}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600">
                Command Center #1 (Primary Default)
                <input
                  disabled={!canEditCommandCenter}
                  value={opsManagerPhone}
                  onChange={(e) => setOpsManagerPhoneLocal(e.target.value)}
                  placeholder="+2567xxxxxxxx"
                  className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Command Center #2 (Backup)
                <input
                  disabled={!canEditCommandCenter}
                  value={commandCenterPhone2}
                  onChange={(e) => setCommandCenterPhone2Local(e.target.value)}
                  placeholder="+2567xxxxxxxx"
                  className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Command Center #3 (Backup)
                <input
                  disabled={!canEditCommandCenter}
                  value={commandCenterPhone3}
                  onChange={(e) => setCommandCenterPhone3Local(e.target.value)}
                  placeholder="+2567xxxxxxxx"
                  className="mt-1 w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </label>
            </div>
            {canEditCommandCenter && (
              <button
                onClick={() => void handleSaveCommandCenterSettings()}
                className="w-full rounded-2xl bg-navy-900 text-white py-2 text-sm font-semibold"
              >
                Save Command Center Numbers
              </button>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Regional Managers (Automatic CC)</p>
              {regions.length === 0 && (
                <p className="text-xs text-slate-400">No regions configured yet.</p>
              )}
              {regions.map((reg) => (
                <div key={reg.id} className="rounded-2xl bg-slate-50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-navy-950">{reg.name}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      disabled={!canEditCommandCenter}
                      value={reg.regionalManagerName ?? ""}
                      onChange={(e) =>
                        setRegions((prev) =>
                          prev.map((r) => (r.id === reg.id ? { ...r, regionalManagerName: e.target.value } : r)),
                        )
                      }
                      placeholder="Regional Manager name"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      disabled={!canEditCommandCenter}
                      value={reg.regionalManagerPhone ?? ""}
                      onChange={(e) =>
                        setRegions((prev) =>
                          prev.map((r) => (r.id === reg.id ? { ...r, regionalManagerPhone: e.target.value } : r)),
                        )
                      }
                      placeholder="+2567xxxxxxxx"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  {canEditCommandCenter && (
                    <button
                      onClick={() => void handleSaveRegionManager(reg)}
                      className="rounded-xl bg-slate-800 text-white px-3 py-1 text-xs font-semibold"
                    >
                      Save Region Contact
                    </button>
                  )}
                </div>
              ))}
              {canEditCommandCenter && (
                <div className="flex gap-2">
                  <input
                    value={newRegionName}
                    onChange={(e) => setNewRegionName(e.target.value)}
                    placeholder="Add region (e.g. Central Region)"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                  />
                  <button
                    onClick={() => void handleAddRegion()}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    + Region
                  </button>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">District / Division Managers (Automatic CC)</p>
              {zones.length === 0 && (
                <p className="text-xs text-slate-400">No districts/divisions configured yet.</p>
              )}
              {zones.map((z) => (
                <div key={z.id} className="rounded-2xl bg-slate-50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-navy-950">{z.name}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      disabled={!canEditCommandCenter}
                      value={z.managerName ?? ""}
                      onChange={(e) =>
                        setZones((prev) =>
                          prev.map((item) => (item.id === z.id ? { ...item, managerName: e.target.value } : item)),
                        )
                      }
                      placeholder="Division/District Manager name"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      disabled={!canEditCommandCenter}
                      value={z.managerPhone ?? ""}
                      onChange={(e) =>
                        setZones((prev) =>
                          prev.map((item) => (item.id === z.id ? { ...item, managerPhone: e.target.value } : item)),
                        )
                      }
                      placeholder="+2567xxxxxxxx"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  {canEditCommandCenter && (
                    <button
                      onClick={() => void handleSaveZoneManager(z)}
                      className="rounded-xl bg-slate-800 text-white px-3 py-1 text-xs font-semibold"
                    >
                      Save Division Contact
                    </button>
                  )}
                </div>
              ))}
              {canEditCommandCenter && regions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <select
                    value={newZoneRegionId}
                    onChange={(e) => setNewZoneRegionId(e.target.value)}
                    className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs bg-white"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <input
                    value={newZoneName}
                    onChange={(e) => setNewZoneName(e.target.value)}
                    placeholder="Add district/division"
                    className="flex-1 min-w-[140px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                  />
                  <button
                    onClick={() => void handleAddZone()}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                  >
                    + Division
                  </button>
                </div>
              )}
            </div>

            {routingSavedMsg && (
              <p className="text-xs font-semibold text-emerald-700">{routingSavedMsg}</p>
            )}
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950 text-indigo-600">Executive Demo Controls</p>
            <div className="flex gap-2">
              <button 
                onClick={async () => {
                  if(confirm("This will WIPE all current data and load the Executive Demo scenario. Proceed?")) {
                    if (isSupabaseAuthenticated()) {
                      alert("Executive Demo is disabled when signed in to a real Supabase account. A fresh company starts clean and pulls master data from Supabase.");
                      return;
                    }
                    await seedExecutiveDemo();
                    window.location.reload();
                  }
                }} 
                className="flex-1 rounded-2xl bg-indigo-600 text-white py-2 text-sm font-semibold shadow-lg active:scale-95 transition-transform"
              >
                Load Exec Demo
              </button>
              <button 
                onClick={async () => {
                  if(confirm("Clear all data?")) {
                    await resetAll();
                    window.location.reload();
                  }
                }} 
                className="flex-1 rounded-2xl border border-red-200 text-red-600 py-2 text-sm font-semibold"
              >
                Reset Clean
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <input value={companyName} onChange={e => setCompanyName(e.target.value)} className="w-full rounded-2xl border px-3 py-2" placeholder="Company name" />
            <input value={companyId} onChange={e => setCompanyId(e.target.value)} className="w-full rounded-2xl border px-3 py-2" placeholder="Company ID" />
            <button onClick={handleExportSetup} className="w-full rounded-2xl bg-emerald-600 text-white py-2 font-semibold">Export zamu_setup.json</button>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Pin supervisor key (paste APENROL)</p>
            <input value={apEnrolInput} onChange={e => setApEnrolInput(e.target.value)} className="w-full rounded-2xl border px-3 py-2" placeholder="APENROL|<deviceId>|<publicKeyB64>" />
            <button onClick={handlePinKey} className="w-full rounded-2xl bg-navy-900 text-white py-2 font-semibold">Pin key</button>
            <p className="text-xs text-slate-500">Pinned: {pinned.length}</p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Import & merge shift logs</p>
            <input type="file" accept="application/json" multiple onChange={handleMergeFiles} className="w-full" />
            {mergeResult && (
              <div className="text-sm space-y-1">
                <p>Files: {mergeResult.totalFiles} (accepted {mergeResult.acceptedFiles}, rejected {mergeResult.rejectedFiles})</p>
                <p>Events added: {mergeResult.totalEventsAdded}, skipped: {mergeResult.totalEventsSkipped}</p>
                <p>Flags: {mergeResult.allFlags.join(", ") || "none"}</p>
                <p>Gaps: {mergeResult.sequenceGaps.join(", ") || "none"}</p>
                {mergeResult.results.map((r: any) => (
                  <div key={r.fileName} className="rounded-lg bg-slate-50 p-2">
                    <p className="font-semibold">{r.fileName}: {r.accepted ? "accepted" : "quarantined"}</p>
                    {r.quarantineReason && <p className="text-red-600 text-xs">{r.quarantineReason}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "supervisor" && (
        <div className="space-y-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Import setup</p>
            <input type="file" accept="application/json" onChange={handleImportSetup} className="w-full" />
            {deviceMeta && <p className="text-xs text-slate-500">Device: {deviceMeta.deviceId} • Company: {deviceMeta.companyId}</p>}
          </div>
          {enrolQrUrl && (
            <div className="rounded-3xl border border-slate-200 bg-white p-4 text-center space-y-2">
              <p className="font-semibold text-navy-950">Enrolment QR</p>
              <img src={enrolQrUrl} alt="APENROL QR" className="mx-auto w-48 h-48" />
              <p className="text-xs font-mono break-all">APENROL|{deviceMeta?.deviceId}|…</p>
            </div>
          )}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Send night log</p>
            <button onClick={handleSendNightLog} className="w-full rounded-2xl bg-emerald-600 text-white py-2 font-semibold">Send Night Log</button>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Command Center #1 (Primary) WhatsApp</p>
            <input
              disabled={!canEditCommandCenter}
              value={opsManagerPhone}
              onChange={(e) => setOpsManagerPhoneLocal(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
            {canEditCommandCenter && (
              <button
                onClick={() => void handleSaveCommandCenterSettings()}
                className="w-full rounded-2xl bg-navy-900 text-white py-2 font-semibold"
              >
                Save Command Center #1 Number
              </button>
            )}
            <p className="text-xs text-slate-500">Used as the default primary destination for SOS, welfare, and critical-exception alerts.</p>
          </div>
        </div>
      )}
    </div>
  );
}