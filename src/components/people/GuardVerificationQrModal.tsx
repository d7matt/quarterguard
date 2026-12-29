/**
 * Modal displaying a scannable Guard Verification QR Badge (V4.4.0).
 * Strictly omits NIN, NSSF, phone, PIN, and pay details.
 */

import { useEffect, useState } from "react";
import { renderQrDataUrl } from "../../lib/qr";
import {
  buildGuardVerificationUrl,
  getGuardBadgeBaseUrl,
  toPublicGuardBadgePayload,
} from "../../lib/guardBadge";
import type { Guard } from "../../types/domain";

interface GuardVerificationQrModalProps {
  guard: Guard | null;
  open: boolean;
  onClose: () => void;
}

export function GuardVerificationQrModal({ guard, open, onClose }: GuardVerificationQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrError, setQrError] = useState<string>("");

  const badgeUrl = guard ? buildGuardVerificationUrl(guard.id, getGuardBadgeBaseUrl()) : "";
  const publicPayload = guard ? toPublicGuardBadgePayload(guard) : null;

  useEffect(() => {
    if (!open || !badgeUrl) return;
    let cancelled = false;
    setQrError("");
    setQrDataUrl("");
    renderQrDataUrl(badgeUrl)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError("Could not generate QR badge image.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, badgeUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !guard || !publicPayload) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Guard Verification QR Badge"
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl space-y-4 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between text-left">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Anti-Impostor ID Badge
            </p>
            <h3 className="text-base font-bold text-navy-950">{publicPayload.name}</h3>
            <p className="text-xs text-slate-500">
              {publicPayload.forceNumber} · {publicPayload.careerRank}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-600 text-2xl leading-none px-1"
            aria-label="Close badge modal"
          >
            &times;
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex flex-col items-center justify-center min-h-[220px]">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`Verification QR badge for ${publicPayload.name}`}
              className="w-48 h-48 rounded-xl bg-white p-2 border border-slate-200"
            />
          ) : qrError ? (
            <p className="text-xs text-rose-600 font-medium">{qrError}</p>
          ) : (
            <p className="text-xs text-slate-500">Generating QR badge…</p>
          )}
          <span
            className={`mt-3 rounded-full px-3 py-1 text-[10px] font-bold uppercase ${
              publicPayload.active && publicPayload.vettingStatus === "VERIFIED"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-900"
            }`}
          >
            {publicPayload.active ? `Active · Vetting ${publicPayload.vettingStatus}` : "Inactive Guard"}
          </span>
        </div>

        <div className="text-left text-xs bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-1">
          <p><span className="text-slate-500">Specialization:</span> <span className="font-semibold text-navy-950">{publicPayload.specialization}</span></p>
          <p><span className="text-slate-500">Company:</span> <span className="font-semibold text-navy-950">{publicPayload.companyName}</span></p>
          <p className="text-[10px] text-slate-600 break-all pt-1">{badgeUrl}</p>
        </div>

        <p className="text-[10px] text-slate-500">
          Public scan shows identity and vetting status only. No NIN, NSSF, or pay data is ever shared.
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl bg-navy-950 text-white py-2.5 text-sm font-semibold min-h-[44px]"
        >
          Done
        </button>
      </div>
    </div>
  );
}
