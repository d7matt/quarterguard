import { useRef, useState } from "react";
import { getAuthContext } from "../../lib/auth";
import {
  exportAskariSetup,
  importAskariSetup,
  serializeAskariSetup,
} from "../../lib/enrolment";
import { listGuards, listSites } from "../../storage/dataService";

export function BackupRestorePanel({ compact = false }: { compact?: boolean }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function handleExport() {
    setBusy(true);
    setNotice(null);
    try {
      const [sites, guards] = await Promise.all([listSites(), listGuards()]);
      const auth = getAuthContext();
      const companyId = auth?.membership?.companyId ?? "local";
      const companyName = "QuarterGuard Zamu Backup";
      const setup = exportAskariSetup(companyName, companyId, sites, guards);
      const json = serializeAskariSetup(setup);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `askari_setup_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice({
        kind: "ok",
        text: `Exported ${setup.sites.length} site(s) and ${setup.guards.length} guard(s) to JSON.`,
      });
    } catch (err) {
      setNotice({
        kind: "error",
        text: `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const text = await file.text();
      const res = await importAskariSetup(text);
      if (!res.ok) {
        setNotice({ kind: "error", text: `Restore failed: ${res.errors.join(" ")}` });
      } else {
        setNotice({
          kind: "ok",
          text: `Restored ${res.sitesImported} site(s) and ${res.guardsImported} guard(s) from ${res.companyName}.`,
        });
      }
    } catch (err) {
      setNotice({
        kind: "error",
        text: `Restore failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className={`rounded-3xl border border-slate-200 bg-white ${compact ? "p-4" : "p-5"} space-y-3`}>
      <div>
        <h3 className="text-base font-bold text-navy-950">Backup &amp; Restore JSON</h3>
        <p className="text-sm text-slate-600">
          Export or restore active sites and guards as a local JSON file (guard PIN secrets are never exported).
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleExport()}
          className="flex-1 min-h-[48px] rounded-2xl bg-navy-950 px-4 py-3 text-sm font-semibold text-white hover:bg-navy-900 disabled:opacity-60"
        >
          {busy ? "Working…" : "Export Backup JSON"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="flex-1 min-h-[48px] rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-navy-950 hover:bg-slate-50 disabled:opacity-60"
        >
          Restore from JSON
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          aria-label="Choose JSON backup file to restore"
          onChange={(e) => void handleImportFile(e)}
          className="sr-only"
        />
      </div>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`rounded-xl border px-3 py-2 text-sm font-medium ${
            notice.kind === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}
