/**
 * Public Anti-Impostor Guard Verification View (V4.4.0).
 *
 * Rendered before the login wall whenever `?verifyGuard=<guardId>` is present.
 * Calls `supabase.rpc('verify_guard_badge', { p_guard_id })` and falls back to
 * local Dexie records when offline or unconfigured.
 *
 * Strictly zero NIN, NSSF, phone, PIN, or pay fields are shown.
 */

import { useCallback, useEffect, useState } from "react";
import { brand } from "../../brand";
import { supabase, isCloudConfigured } from "../../lib/supabase";
import { isOnline } from "../../storage/cloudSync";
import { getDatabase } from "../../storage/db";
import {
  normalizeRpcGuardBadgePayload,
  toPublicGuardBadgePayload,
  type GuardBadgePublicPayload,
} from "../../lib/guardBadge";

interface VerifyGuardBadgeViewProps {
  guardId: string;
  onContinueToApp?: () => void;
}

type SourceMode = "cloud" | "local" | "none";

export function VerifyGuardBadgeView({ guardId, onContinueToApp }: VerifyGuardBadgeViewProps) {
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<GuardBadgePublicPayload | null>(null);
  const [source, setSource] = useState<SourceMode>("none");
  const [errorMsg, setErrorMsg] = useState("");

  const verify = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    setPayload(null);
    setSource("none");

    // 1. Try public Supabase RPC when configured and online.
    if (supabase && isCloudConfigured() && isOnline()) {
      try {
        const { data, error } = await supabase.rpc("verify_guard_badge", {
          p_guard_id: guardId,
        });
        if (!error && data) {
          const normalized = normalizeRpcGuardBadgePayload(data, guardId);
          if (normalized) {
            setPayload(normalized);
            setSource("cloud");
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to offline/local fallback below.
      }
    }

    // 2. Offline / local Dexie fallback.
    try {
      const db = await getDatabase();
      const localGuard = await db.guards.get(guardId);
      if (localGuard) {
        setPayload(toPublicGuardBadgePayload(localGuard));
        setSource("local");
        setLoading(false);
        return;
      }
    } catch {
      setErrorMsg("Unable to access verification records right now.");
    }

    setLoading(false);
  }, [guardId]);

  useEffect(() => {
    void verify();
  }, [verify]);

  const isVerifiedActive = !!(payload && payload.active && payload.vettingStatus === "VERIFIED");

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-lg overflow-hidden">
        <div className="bg-navy-950 text-white px-5 py-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              {brand.name} · Public ID Check
            </p>
            <h1 className="text-lg font-bold">Guard Verification Badge</h1>
          </div>
          <span className="text-2xl" aria-hidden="true">🛡️</span>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-semibold text-navy-950">Checking guard credentials…</p>
              <p className="text-xs text-slate-500">Badge ID: {guardId}</p>
            </div>
          ) : payload ? (
            <>
              <div
                className={`rounded-2xl p-4 border text-center space-y-1 ${
                  isVerifiedActive
                    ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                    : "bg-rose-50 border-rose-200 text-rose-950"
                }`}
                role="status"
              >
                <p className="text-2xl" aria-hidden="true">
                  {isVerifiedActive ? "✅" : "⚠️"}
                </p>
                <h2 className="text-base font-black uppercase tracking-wide">
                  {isVerifiedActive
                    ? "Verified Active Guard"
                    : "Inactive / Unverified Warning"}
                </h2>
                <p className="text-xs opacity-80">
                  {isVerifiedActive
                    ? "This guard is active and police-vetted."
                    : !payload.active
                      ? "Do NOT grant entry. This guard record is inactive."
                      : `Caution: Guard vetting status is ${payload.vettingStatus}.`}
                </p>
              </div>

              <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50 text-sm">
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Name</dt>
                  <dd className="font-bold text-navy-950 text-right">{payload.name}</dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Force Number</dt>
                  <dd className="font-mono font-semibold text-navy-950 text-right">{payload.forceNumber}</dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Specialization</dt>
                  <dd className="font-semibold text-navy-950 text-right">{payload.specialization}</dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Career Rank</dt>
                  <dd className="font-semibold text-navy-950 text-right">{payload.careerRank}</dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Vetting Status</dt>
                  <dd
                    className={`font-bold text-right ${
                      payload.vettingStatus === "VERIFIED"
                        ? "text-emerald-700"
                        : payload.vettingStatus === "EXPIRED"
                          ? "text-rose-700"
                          : "text-amber-700"
                    }`}
                  >
                    {payload.vettingStatus}
                  </dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-3">
                  <dt className="text-slate-500">Company</dt>
                  <dd className="font-semibold text-navy-950 text-right">{payload.companyName}</dd>
                </div>
              </dl>

              <p className="text-[11px] text-slate-500 text-center">
                {source === "cloud"
                  ? "Verified live against company registry."
                  : "Verified from offline device cache."}
              </p>
            </>
          ) : (
            <div
              className="rounded-2xl p-5 bg-rose-50 border border-rose-200 text-rose-950 text-center space-y-2"
              role="alert"
            >
              <p className="text-3xl" aria-hidden="true">⛔</p>
              <h2 className="text-base font-black uppercase tracking-wide">
                Inactive / Unverified Warning
              </h2>
              <p className="text-xs text-rose-900">
                No active guard record matched this verification badge. Do not grant access without confirming with the security company control room.
              </p>
              {errorMsg && <p className="text-[11px] text-rose-700">{errorMsg}</p>}
              <p className="text-[10px] font-mono text-rose-700 break-all">Scanned ID: {guardId}</p>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void verify()}
              className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700 min-h-[44px]"
            >
              Re-verify
            </button>
            {onContinueToApp && (
              <button
                type="button"
                onClick={onContinueToApp}
                className="flex-1 rounded-xl bg-navy-950 text-white py-2.5 text-xs font-semibold min-h-[44px]"
              >
                Open {brand.module.name}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
