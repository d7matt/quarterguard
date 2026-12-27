import { useEffect, useState } from "react";
import { listSites, listGuards, resetAll, seedExecutiveDemo } from "../../storage/dataService";
import { isSupabaseAuthenticated } from "../../lib/auth";
import { listPinnedDevices, pinDeviceKey, parseApEnrol, exportAskariSetup, serializeAskariSetup, generateDeviceKeypair, loadDeviceMetadata, saveDeviceMetadata, deserializeAskariSetup } from "../../lib/enrolment";
import { shiftExportFilename } from "../../lib/shiftExport";
import { mergeShiftFiles } from "../../lib/shiftMerge";
import { genesisHash } from "../../lib/hash";
import { renderQrDataUrl } from "../../lib/qr";
import { getOpsManagerPhone, setOpsManagerPhone } from "../../lib/whatsapp";
import type { Site, Guard } from "../../types/domain";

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

  useEffect(() => {
    (async () => {
      const [s, g] = await Promise.all([listSites(), listGuards()]);
      setSites(s);
      setGuards(g);
      setPinned(await listPinnedDevices());
      const meta = await loadDeviceMetadata();
      if (meta) setDeviceMeta(meta);
    })();
  }, []);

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
            <p className="font-semibold text-navy-950">Control Room / Operations Manager WhatsApp</p>
            <input
              value={opsManagerPhone}
              onChange={(e) => setOpsManagerPhoneLocal(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="w-full rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-navy-950 focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
            <button
              onClick={() => {
                if (setOpsManagerPhone(opsManagerPhone)) {
                  alert("Control Room WhatsApp number saved.");
                } else {
                  alert("Please enter a valid phone number (e.g. +2567xxxxxxxx).");
                }
              }}
              className="w-full rounded-2xl bg-navy-900 text-white py-2 font-semibold"
            >
              Save WhatsApp Number
            </button>
            <p className="text-xs text-slate-500">Used for instant critical-exception WhatsApp alerts. Stored locally.</p>
          </div>
        </div>
      )}
    </div>
  );
}