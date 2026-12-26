import { useState } from "react";
import type { Guard } from "../../types/domain";

interface Props {
  guard: Guard | null;
  open: boolean;
  onClose: () => void;
}

const TABS = ["Today", "Profile & Readiness", "Deployment History", "Directives & Conduct"] as const;
type Tab = (typeof TABS)[number];

function mask(value?: string) {
  if (!value) return "—";
  if (value.length <= 4) return "****";
  return "*".repeat(value.length - 4) + value.slice(-4);
}

export function GuardProfileDrawer({ guard, open, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("Today");
  const [directive, setDirective] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "URGENT">("NORMAL");

  if (!open || !guard) return null;

  const vettingExpiry = guard.vettingExpiryDate ? new Date(guard.vettingExpiryDate) : null;
  const daysToExpiry = vettingExpiry
    ? Math.ceil((vettingExpiry.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;

  const expiryColor =
    daysToExpiry === null
      ? "text-slate-500"
      : daysToExpiry <= 7
      ? "text-red-600"
      : daysToExpiry <= 14
      ? "text-amber-600"
      : daysToExpiry <= 30
      ? "text-amber-500"
      : "text-emerald-600";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        className="w-full max-w-2xl bg-white rounded-t-2xl p-4 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-3">
          <div>
            <h2 className="font-bold text-navy-950">{guard.name}</h2>
            <p className="text-xs text-slate-500">{guard.badgeForceId} • {guard.role}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 text-xl leading-none">&times;</button>
        </div>

        <div className="flex gap-2 mb-4 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap ${
                tab === t ? "bg-navy-900 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === "Today" && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Post:</span>
              <span className="font-medium">Assigned post (see roster)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Shift status:</span>
              <span className="font-medium">On duty</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Post-orders ack:</span>
              <span className="font-medium">—</span>
            </div>
            <div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  guard.role === "GUARD" ? "bg-slate-100 text-slate-800" : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {guard.role === "GUARD" ? "Unarmed" : "Armed"}
              </span>
            </div>
          </div>
        )}

        {tab === "Profile & Readiness" && (
          <div className="space-y-3 text-sm">
            <div><span className="text-slate-400">Force ID:</span> <span className="font-medium">{guard.badgeForceId}</span></div>
            <div><span className="text-slate-400">NIN:</span> <span className="font-medium">{mask(guard.nin)}</span></div>
            <div><span className="text-slate-400">NSSF:</span> <span className="font-medium">{mask(guard.nssfNumber)}</span></div>
            <div>
              <span className="text-slate-400">Police vetting:</span>{" "}
              <span className={`font-medium ${expiryColor}`}>
                {guard.policeVettingStatus ?? "PENDING"}
                {daysToExpiry !== null ? ` (${daysToExpiry}d)` : ""}
              </span>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Issued kit</label>
              <div className="flex flex-wrap gap-2">
                {(guard.issuedKit || []).map((k) => (
                  <span key={k} className="bg-slate-50 px-2 py-1 rounded-lg border border-slate-100 text-[11px]">{k}</span>
                ))}
                {(guard.issuedKit || []).length === 0 && <span className="text-xs text-slate-400">None issued</span>}
              </div>
            </div>
          </div>
        )}

        {tab === "Deployment History" && (
          <div className="space-y-2 text-sm text-slate-500">
            <p>Recent shifts worked: —</p>
            <p>Attendance %: —</p>
            <p>Late reliefs: —</p>
            <p>Missed scans: —</p>
          </div>
        )}

        {tab === "Directives & Conduct" && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-500">No directives yet.</p>
            <div className="border-t pt-3 space-y-2">
              <textarea
                value={directive}
                onChange={(e) => setDirective(e.target.value)}
                placeholder="Send directive (Auto-CC Supervisor)…"
                className="w-full border border-slate-200 rounded-lg p-2 text-sm"
                rows={3}
              />
              <div className="flex items-center gap-2">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as "NORMAL" | "URGENT")}
                  className="border border-slate-200 rounded-lg px-2 py-1 text-xs"
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="URGENT">URGENT</option>
                </select>
                <button
                  onClick={() => { setDirective(""); }}
                  className="bg-navy-900 text-white text-xs font-bold px-3 py-1.5 rounded-lg"
                >
                  Send Directive
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}