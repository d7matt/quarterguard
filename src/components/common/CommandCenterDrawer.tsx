import { useState, useEffect } from "react";
import { getAuthContext } from "../../lib/auth";
import { getWhatsAppNumberForRole, sendWhatsAppAlert, getOpsManagerPhone } from "../../lib/whatsapp";

export function CommandCenterDrawer({ open, onClose, onNavigate }: { open: boolean; onClose: () => void; onNavigate?: (tab: any) => void }) {
  const [gps, setGps] = useState<string>("");
  const ctx = getAuthContext();
  const role = ctx?.membership?.role ?? "DIRECTOR";

  useEffect(() => {
    let isMounted = true;
    if (open) {
      (async () => {
        try {
          const { Geolocation } = await import("@capacitor/geolocation");
          const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 5000 });
          if (isMounted && pos?.coords) {
            setGps(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
            return;
          }
        } catch {
          // fallback to web geolocation
        }

        if (isMounted && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => isMounted && setGps(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`),
            () => isMounted && setGps("GPS unavailable — check last site"),
            { enableHighAccuracy: true, timeout: 5000 }
          );
        } else if (isMounted) {
          setGps("GPS unavailable — check last site");
        }
      })();
    }
    return () => { isMounted = false; };
  }, [open]);

  if (!open) return null;

  const phone = getWhatsAppNumberForRole(role as any);
  const msg = `🚨 *QuarterGuard V3.2 Command Desk*\n• Role: ${role}\n• User: ${ctx?.email ?? "Demo"}\n• Site: ${ctx?.membership?.zoneId ?? "N/A"}\n• GPS: ${gps || "capturing..."}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-navy-950">Command Center</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-sm font-semibold">✕</button>
        </div>
        {!getOpsManagerPhone() && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-medium">
            ⚠️ Configure Control Room Duty Officer Phone before sending SOS or WhatsApp alerts.
          </div>
        )}

        <button
          onClick={() => {
            if (onNavigate) onNavigate("rapid-response");
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-rose-600 text-white font-semibold text-sm shadow-md hover:bg-rose-700 flex items-center justify-center gap-2"
        >
          <span>🚨</span> Rapid Response &amp; Alarm Dispatch
        </button>

        <button
          onClick={() => {
            if (onNavigate) onNavigate("k9-registry");
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-amber-600 text-white font-semibold text-sm shadow-md hover:bg-amber-700 flex items-center justify-center gap-2"
        >
          <span>🐕</span> K9 Dog Registry &amp; Vet Clearance
        </button>

        <button
          onClick={() => {
            if (onNavigate) onNavigate("gate-log");
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-indigo-600 text-white font-semibold text-sm shadow-md hover:bg-indigo-700 flex items-center justify-center gap-2"
        >
          <span>📋</span> Visitor & Delivery Gate Log
        </button>

        <button
          onClick={() => {
            if (onNavigate) onNavigate("occurrence-book");
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-slate-900 text-white font-semibold text-sm shadow-md hover:bg-slate-800 flex items-center justify-center gap-2"
        >
          <span>📒</span> Digital Occurrence Book (OB)
        </button>

        <button
          onClick={() => {
            if (onNavigate) onNavigate("command-settings");
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-navy-950 font-semibold text-sm flex items-center justify-center gap-2 border border-slate-200"
        >
          <span>⚙️</span> Command Center &amp; Escalation Contacts
        </button>

        <button
          disabled={!phone}
          onClick={() => phone && sendWhatsAppAlert(phone, msg)}
          className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-semibold text-sm shadow-md hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          <span>💬</span> {phone ? "WhatsApp Control Room / Duty Officer" : "Configure Control Room Duty Officer Phone"}
        </button>

        <a
          href="tel:+256762900282"
          className="w-full py-3 rounded-2xl bg-navy-950 text-white font-semibold text-sm shadow-md hover:bg-navy-900 flex items-center justify-center gap-2"
        >
          <span>📞</span> Call Control Room
        </a>

        <a
          href="tel:+256762900282"
          className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-navy-950 font-semibold text-sm flex items-center justify-center gap-2"
        >
          <span>🛠️</span> QuarterGuard Technical Support (+256 762 900 282)
        </a>

        <button
          onClick={onClose}
          className="w-full py-2.5 text-center text-xs text-slate-500 hover:text-navy-950 font-medium"
        >
          Close
        </button>
      </div>
    </div>
  );
}
