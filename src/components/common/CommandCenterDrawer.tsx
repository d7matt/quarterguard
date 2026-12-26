import { useState, useEffect } from "react";
import { getAuthContext } from "../../lib/auth";
import { getWhatsAppNumberForRole, sendWhatsAppAlert } from "../../lib/whatsapp";

export function CommandCenterDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [gps, setGps] = useState<string>("");
  const ctx = getAuthContext();
  const role = ctx?.membership?.role ?? "DIRECTOR";

  useEffect(() => {
    if (open && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setGps(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`),
        () => setGps("GPS unavailable"),
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }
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
        <p className="text-xs text-slate-500">Role-routed 1-tap actions for {role}.</p>

        <button
          onClick={() => sendWhatsAppAlert(phone, msg)}
          className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-semibold text-sm shadow-md hover:bg-emerald-700 flex items-center justify-center gap-2"
        >
          <span>💬</span> WhatsApp Control Room / Duty Officer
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
