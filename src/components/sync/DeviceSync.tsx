import { useEffect, useState } from "react";
import { listSites, listGuards, resetAll, seedExecutiveDemo, getDatabase } from "../../storage/dataService";
import { isSupabaseAuthenticated } from "../../lib/auth";
import { listPinnedDevices, pinDeviceKey, parseApEnrol, exportAskariSetup, serializeAskariSetup, generateDeviceKeypair, loadDeviceMetadata, saveDeviceMetadata, deserializeAskariSetup } from "../../lib/enrolment";
import { shiftExportFilename } from "../../lib/shiftExport";
import { shareOrDownloadText } from "../../lib/exportImport";
import { mergeShiftFiles } from "../../lib/shiftMerge";
import { genesisHash } from "../../lib/hash";
import { renderQrDataUrl } from "../../lib/qr";
import { CommandCenterSettings } from "../sites/CommandCenterSettings";
import { setOpsManagerPhone, setClientDeskPhone } from "../../lib/whatsapp";
import { pruneSyncedLocalRecords } from "../../storage/db";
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
  const [retentionDays, setRetentionDays] = useState(30);
  const [dutyOfficerPhone, setDutyOfficerPhone] = useState(getOpsManagerPhone() || "");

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

  async function handleExportSetup() {
    const data = exportAskariSetup(companyName, companyId, sites, guards);
    await shareOrDownloadText("zamu_setup.json", serializeAskariSetup(data), "application/json", "Export Setup JSON");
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
    await shareOrDownloadText(
      shiftExportFilename(deviceMeta.deviceId, new Date().toISOString().slice(0, 10)),
      json,
      "application/json",
      "Share Night Log",
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button onClick={() => setMode("manager")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border ${mode === "manager" ? "bg-navy-900 text-white" : "border-slate-300"}`}>Manager</button>
        <button onClick={() => setMode("supervisor")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border ${mode === "supervisor" ? "bg-navy-900 text-white" : "border-slate-300"}`}>Supervisor</button>
      </div>

      {mode === "manager" && (
        <div className="space-y-4">
          <CommandCenterSettings />

          {!import.meta.env.PROD && (
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950 text-emerald-600">Executive Demo Controls</p>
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
                className="flex-1 rounded-2xl bg-emerald-600 text-white py-2 text-sm font-semibold shadow-lg active:scale-95 transition-transform"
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
          )}

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <input value={companyName} onChange={e => setCompanyName(e.target.value)} className="w-full rounded-2xl border px-3 py-2" placeholder="Company name" />
            <input value={companyId} onChange={e => setCompanyId(e.target.value)} className="w-full rounded-2xl border px-3 py-2" placeholder="Company ID" />
            <div className="space-y-2">
              <label className="text-sm font-medium text-navy-950">Duty Officer Phone</label>
              <input
                value={dutyOfficerPhone}
                onChange={e => setDutyOfficerPhone(e.target.value)}
                className="w-full rounded-xl border px-3 py-2"
                placeholder="+256 7XXXXXXXX"
                disabled={signingOut}
              />
              <small className="text-xs text-slate-500">SOS alerts and WhatsApp commands use this number</small>
            </div>
            <button
              onClick={async () => {
                if (signingOut) return;
                setSigningOut(true);
                try {
                  await setOpsManagerPhone(dutyOfficerPhone);
                  alert("Duty Officer phone updated successfully.");
                } catch {
                  alert("Failed to update duty officer phone.");
                }
                setSigningOut(false);
              }}
              className="w-full rounded-2xl bg-navy-900 text-white py-2 font-semibold shadow-sm hover:bg-navy-800 transition-colors"
            >
              Save Duty Officer Phone
            </button>
            <button
              onClick={async () => {
                if (signingOut) return;
                setSigningOut(true);
                try {
                  await setClientDeskPhone(dutyOfficerPhone);
                  alert("Client Desk Phone updated successfully.");
                } catch {
                  alert("Failed to update client desk phone.");
                }
                setSigningOut(false);
              }}
              className="w-full rounded-2xl bg-emerald-600 text-white py-2 font-semibold shadow-sm hover:bg-emerald-500 transition-colors"
            >
              Save Client Desk Phone
            </button>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="font-semibold text-navy-950">Auto-Prune Synced Cache Older Than:</p>
            <select
              value={retentionDays}
              onChange={e => setRetentionDays(Number(e.target.value))}
              className="w-full rounded-xl border px-3 py-2 text-sm"
            >
              <option value={14}>14 Days</option>
              <option value={30} selected>30 Days</option>
              <option value={60}>60 Days</option>
            </select>
            <button
              onClick={async () => {
                if (signingOut) return;
                setSigningOut(true);
                try {
                  const deleted = await pruneSyncedLocalRecords(retentionDays);
                  alert(`Pruned ${deleted} synced records older than ${retentionDays} days.`);
                } catch {
                  alert("Failed to prune synced records.");
                }
                setSigningOut(false);
              }}
              className="w-full rounded-2xl bg-amber-600 text-white py-2 font-semibold shadow-sm hover:bg-amber-500 transition-colors"
            >
              Prune Now
            </button>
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
      )

      {/* Unsent Outbox Queue Breakdown */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="font-semibold text-navy-950">Unsent Outbox Queue</p>
        <div className="h-64 overflow-y-auto space-y-2">
          {(() => {
            const db = getDatabase();
            const unsentTables = [
              "logs",
              "incidents",
              "sites",
              "guards",
              "rosterAssignments",
              "armouryLogs",
              "payStatements",
              "leaveRequests",
              "occurrenceBookEntries",
              "facilityChecks",
              "rapidResponseDispatches",
              "k9Units",
              "visitorLogs",
              "clientTickets",
              "guardCommendations",
              "extraGuardRequests",
              "publishedClientEvents",
              "clientNotifications",
            ];
            return (
              <div className="space-y-1 text-sm">
                {async () => {
                  const counts: Record<string, number> = {};
                  for (const table of unsentTables) {
                    try {
                      const tbl = db[table as keyof Dexie];
                      if (tbl) {
                        const count = await tbl.count((row: any) => !row.syncedAtUtc);
                        if (count > 0) {
                          counts[table] = count;
                        }
                      }
                    } catch {}
                  }
                  // Also check welfare meta rows
                  try {
                    const welfareRows = await db.meta.filter((r: any) => r.key.startsWith("welfare-out:")).toArray();
                    let welfareCount = 0;
                    for (const row of welfareRows) {
                      try {
                        const parsed = JSON.parse(row.value) as { syncedAtUtc?: string | null; syncStatus?: string };
                        const unsent =
                          typeof parsed.syncStatus === "string"
                            ? parsed.syncStatus !== "sent"
                            : parsed.syncedAtUtc == null || parsed.syncedAtUtc === "";
                        if (unsent) welfareCount += 1;
                      } catch {}
                    }
                    if (welfareCount > 0) counts["welfare"] = welfareCount;
                  } catch {}
                  // Also check audit events
                  if (typeof localStorage !== "undefined") {
                    try {
                      const raw = localStorage.getItem("askaripulse:auditEvents");
                      if (raw) {
                        const auditRows = JSON.parse(raw) as any[];
                        if (Array.isArray(auditRows)) {
                          const unsentAudit = auditRows.filter((r: any) => !(r as any)?.syncedAtUtc);
                          if (unsentAudit.length > 0) counts["audit"] = unsentAudit.length;
                        }
                      }
                    } catch {}
                  }
                  // Render the counts
                  const total = Object.values(counts).reduce((a, b) => a + b, 0);
                  if (Object.keys(counts).length === 0) {
                    return <p className="text-slate-500">No unsent records.</p>;
                  }
                  return (
                    <div>
                      <p className="font-medium">Total unsent: {total}</p>
                      {Object.entries(counts).map(([table, count]) => (
                        <div key={table} className="flex justify-between text-slate-600">
                          <span>{table}</span>
                          <span>{count}</span>
                        </div>
                      ))}
                    </div>
                  );
                }()}
              </div>
            );
          })()}
        </div>
        <div className="mt-3 space-y-2">
          <button
            onClick={async () => {
              if (signingOut) return;
              setSigningOut(true);
              try {
                // Retry upload - just trigger syncNow
                const { pushed } = await (await import("../../storage/cloudSync")).syncNow();
                alert(`Retry Upload: ${pushed} records re-attempted.`);
              } catch {
                alert("Retry upload failed.");
              }
              setSigningOut(false);
            }}
            className="flex-1 rounded-2xl bg-emerald-600 text-white py-2 font-semibold shadow-sm hover:bg-emerald-500 transition-colors">
            Retry Upload Now
          </button>
          <button
            onClick={async () => {
              if (signingOut) return;
              setSigningOut(true);
              try {
                const db = await getDatabase();
                const setup = await exportAskariSetup(companyName, companyId, await db.sites.toArray(), await db.guards.toArray());
                await shareOrDownloadText("zamu-unsent-queue-backup.json", JSON.stringify(setup, null, 2), "application/json", "Export Backup JSON");
                alert("Backup JSON exported.");
              } catch {
                alert("Failed to export backup.");
              }
              setSigningOut(false);
            }}
            className="flex-1 rounded-2xl bg-navy-950 text-white py-2 font-semibold shadow-sm hover:bg-navy-900 transition-colors">
            Export Backup JSON
          </button>
          <button
            onClick={async () => {
              if (signingOut) return;
              setSigningOut(true);
              try {
                // Clear stuck rows - delete unsynced records
                const db = await getDatabase();
                const unsentTables = [
                  "logs", "incidents", "sites", "guards", "rosterAssignments",
                  "armouryLogs", "payStatements", "leaveRequests", "occurrenceBookEntries",
                  "facilityChecks", "rapidResponseDispatches", "k9Units", "visitorLogs",
                  "clientTickets", "guardCommendations", "extraGuardRequests",
                  "publishedClientEvents", "clientNotifications",
                ];
                for (const table of unsentTables) {
                  try {
                    const tbl = db[table as keyof Dexie];
                    if (tbl) {
                      const rows = await tbl.toArray();
                      const unsent = rows.filter((row: any) => !row.syncedAtUtc);
                      if (unsent.length > 0) {
                        await tbl.bulkDelete(unsent.map((r: any) => r.id));
                      }
                    }
                  } catch {}
                }
                // Also clear audit events
                if (typeof localStorage !== "undefined") {
                  localStorage.removeItem("askaripulse:auditEvents");
                }
                alert("Stuck rows cleared.");
              } catch {
                alert("Failed to clear stuck rows.");
              }
              setSigningOut(false);
            }}
            className="flex-1 rounded-2xl border border-red-300 text-red-600 py-2 font-semibold shadow-sm hover:bg-red-100 transition-colors">
            Clear Stuck Rows
          </button>
        </div>
      </div>

      {mode === "supervisor" && (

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

          <CommandCenterSettings />
        </div>
      )}
    </div>
  );
}