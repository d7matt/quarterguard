import { useState, useEffect } from "react";
import { getAuthContext } from "../../lib/auth";
import { triggerAutomaticSosAlert } from "../../lib/sosAlert";
import {
  getControlRoomDialNumber,
  getOpsManagerPhone,
  getWhatsAppNumberForRole,
  QUARTERGUARD_SOFTWARE_SUPPORT_LABEL,
  QUARTERGUARD_SOFTWARE_SUPPORT_PHONE,
  sendWhatsAppAlert,
} from "../../lib/whatsapp";

export function CommandCenterDrawer({ open, onClose, onNavigate }: { open: boolean; onClose: () => void; onNavigate?: (tab: any) => void }) {
  const [gps, setGps] = useState<string>("");
  const [sosBanner, setSosBanner] = useState<string | null>(null);
  const [sendingSos, setSendingSos] = useState(false);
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const phone = getWhatsAppNumberForRole(role as any);
  const msg = `🚨 *QuarterGuard v5.1.1 Command Desk*\n• Role: ${role}\n• User: ${ctx?.email ?? "Demo"}\n• Site: ${ctx?.membership?.zoneId ?? "N/A"}\n• GPS: ${gps || "capturing..."}`;
  const hasDutyOfficer = phone.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Center"
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-navy-950">Command Center</h3>
          <button
            type="button"
            aria-label="Close Command Center"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] rounded-full text-slate-600 hover:bg-slate-100 hover:text-navy-950 text-base font-semibold"
          >
            ✕
          </button>
        </div>
        {!getOpsManagerPhone() && (
          <div
            className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-sm text-amber-900 font-medium cursor-pointer hover:bg-amber-100"
            onClick={() => { if (onNavigate) onNavigate("device-sync"); }}
          >
            Configure Control Room Duty Officer Phone before sending SOS or WhatsApp alerts.
          </div>
        )}

        {sosBanner && (
          <div role="status" className="p-3 bg-rose-700 text-white rounded-xl text-xs font-bold text-center tracking-wide">
            {sosBanner}
          </div>
        )}

        <button
          type="button"
          disabled={sendingSos}
          onClick={() => {
            setSendingSos(true);
            void triggerAutomaticSosAlert({
              triggeredByRole: role,
              triggeredById: ctx?.userId ?? ctx?.email ?? "COMMAND_DRAWER",
              dutyOfficerPhone: getOpsManagerPhone() || null,
            })
              .then((res) => setSosBanner(res.bannerMessage))
              .finally(() => setSendingSos(false));
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-rose-700 text-white font-black text-sm shadow-md hover:bg-rose-800 disabled:opacity-60 flex items-center justify-center gap-2"
        >
          <span>🆘</span> {sendingSos ? "Sending Emergency SOS…" : "Trigger Emergency SOS Alert"}
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate("rapid-response");
            onClose();
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-red-600 text-white font-semibold text-sm shadow-md hover:bg-red-700 flex items-center justify-center gap-2"
        >
          <span>🚨</span> Rapid Response &amp; Alarm Dispatch
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate("k9-registry");
            onClose();
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-navy-950 text-white font-semibold text-sm shadow-sm hover:bg-navy-900 flex items-center justify-center gap-2"
        >
          <span>🐕</span> K9 Dog Registry &amp; Vet Clearance
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate("gate-log");
            onClose();
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-slate-800 text-white font-semibold text-sm shadow-sm hover:bg-slate-700 flex items-center justify-center gap-2"
        >
          <span>📋</span> Visitor &amp; Delivery Gate Log
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate("occurrence-book");
            onClose();
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-slate-900 text-white font-semibold text-sm shadow-sm hover:bg-slate-800 flex items-center justify-center gap-2"
        >
          <span>📒</span> Digital Occurrence Book (OB)
        </button>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) onNavigate("command-settings");
            onClose();
          }}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-navy-950 font-semibold text-sm flex items-center justify-center gap-2 border border-slate-200"
        >
          <span>⚙️</span> Command Center &amp; Backup Settings
        </button>

        <button
          type="button"
          disabled={!phone}
          onClick={() => phone && sendWhatsAppAlert(phone, msg)}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-emerald-600 text-white font-semibold text-sm shadow-sm hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          <span>💬</span> {phone ? "WhatsApp Control Room / Duty Officer" : "Configure Control Room Duty Officer Phone"}
        </button>

        <a
          href={`tel:${getControlRoomDialNumber()}`}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-navy-950 text-white font-semibold text-sm shadow-sm hover:bg-navy-900 flex items-center justify-center gap-2"
        >
          <span>📞</span> {getOpsManagerPhone() ? "Call Control Room" : "Call Emergency Services (999)"}
        </a>

        <a
          href={`tel:${QUARTERGUARD_SOFTWARE_SUPPORT_PHONE}`}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-navy-950 font-semibold text-sm flex items-center justify-center gap-2"
        >
          <span>🛠️</span> {QUARTERGUARD_SOFTWARE_SUPPORT_LABEL} (+256 762 900 282)
        </a>

        <button
          type="button"
          onClick={() => { if (onNavigate) onNavigate("device-sync"); onClose(); }}
          className="w-full min-h-[48px] py-2.5 rounded-2xl bg-navy-950 text-white font-semibold text-sm shadow-sm hover:bg-navy-900 flex items-center justify-center gap-2"
        >
          <span>🔄</span> Sync, SOS Phone & Storage
        </button>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] py-2.5 text-center text-sm text-slate-600 hover:text-navy-950 font-semibold"
        >
          Close
        </button>
      </div>
    </div>
  );
}
