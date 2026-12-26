import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { listSites, listGuards, createCheckIn, listLogs } from "../../storage/dataService";
import { ScreenHeader } from "../ScreenHeader";
import { GuardLookupInput } from "../common/GuardLookupInput";
import type { Site, Guard, CheckInStatus, CheckInSource } from "../../types/domain";
import { isDuplicateWarning, validateCheckInInput } from "../../lib/validation";
import { haversineMeters, evaluateStrictVerified } from "../../lib/fraud";
import { isOnline, syncNow } from "../../storage/cloudSync";
import { BrowserMultiFormatReader } from "@zxing/browser";

const LAST_GUARD_KEY = "askaripulse:lastGuardKey";

type Step = "scan" | "confirm" | "success";

export function PatrolCheckIn() {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [selectedGuardId, setSelectedGuardId] = useState<string | null>(null);
  const [pinVerified, setPinVerified] = useState(false);
  // Tracks which guard the current PIN verification applies to. PIN is only
  // cleared when the user explicitly picks a *different* guard ID.
  const [pinVerifiedForGuardId, setPinVerifiedForGuardId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("scan");
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [source, setSource] = useState<CheckInSource>("QR");
  const [status, setStatus] = useState<CheckInStatus>("ALL_CLEAR");
  const [notes, setNotes] = useState("");
  const [locationMethod, setLocationMethod] = useState<"GPS" | "MANUAL">("GPS");
  const [manualLabel, setManualLabel] = useState("");
  const [gps, setGps] = useState<{ lat: number; lng: number; accuracyMeters?: number; capturedAt?: string } | undefined>();
  const [isMockGps, setIsMockGps] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [cameraRunning, setCameraRunning] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [postOrdersVerified, setPostOrdersVerified] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const [pinConfirmationMsg, setPinConfirmationMsg] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Ref so handleGuardChange always reads the latest verified-guard id (avoids
  // stale-closure bugs when onAuthenticate and onChange fire in the same tick).
  const pinVerifiedForGuardIdRef = useRef(pinVerifiedForGuardId);
  pinVerifiedForGuardIdRef.current = pinVerifiedForGuardId;
  // Set synchronously in handleGuardAuthenticated (not via state) so handleGuardChange,
  // which GuardLookupInput calls immediately after onAuthenticate in the same tick,
  // can recognize that this same guard was just verified.
  const justAuthenticatedGuardIdRef = useRef<string | null>(null);

  useEffect(() => {
    (async () => {
      const [s, g] = await Promise.all([listSites(), listGuards()]);
      setSites(s.filter((x) => x.active));
      setGuards(g.filter((x) => x.active));
      // Restore last used guard
      const last = typeof localStorage !== "undefined" ? localStorage.getItem(LAST_GUARD_KEY) : null;
      if (last && g.some((x) => x.id === last)) setSelectedGuardId(last);
    })();
  }, []);

  const selectedSite = useMemo(() => sites.find((s) => s.id === selectedSiteId), [sites, selectedSiteId]);
  const selectedGuard = useMemo(() => guards.find((g) => g.id === selectedGuardId), [guards, selectedGuardId]);

  // Distance from the live GPS fix to the selected site (for the geofence gate).
  const distanceFromSiteMeters = useMemo(() => {
    if (!gps || !selectedSite) return null;
    return haversineMeters(gps.lat, gps.lng, selectedSite.lat, selectedSite.lng);
  }, [gps, selectedSite]);

  async function startCamera() {
    setCameraError("");
    setVerifyError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraRunning(true); if (videoRef.current) videoRef.current.srcObject = stream;
      const BD = (window as any).BarcodeDetector;
      if (BD) {
        const detector = new BD({ formats: ["qr_code"] });
        const interval = setInterval(async () => {
          if (!videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes && codes.length) {
              const raw = codes[0].rawValue as string;
              handleScanned(raw);
              clearInterval(interval);
            }
          } catch {}
        }, 500);
        (videoRef.current as any)._interval = interval;
      } else {
        // fallback: zxing
        try {
          const reader = new BrowserMultiFormatReader();
          reader.decodeFromVideoElement(videoRef.current!, (result) => {
            if (result) {
              handleScanned(result.getText());
            }
          });
          (videoRef.current as any)._zxing = reader;
        } catch (e) {
          setCameraError("Scanner unavailable; use manual entry.");
        }
      }
    } catch (e: any) {
      setCameraError("Camera permission denied or unavailable. Use manual entry below.");
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraRunning(false);
    if (videoRef.current && (videoRef.current as any)._interval) {
      clearInterval((videoRef.current as any)._interval);
    }
  }

  async function toggleTorch() {
    if (!streamRef.current) return;
    const track = streamRef.current.getVideoTracks()[0];
    if (!track) return;
    try {
      const newTorch = !torchOn;
      await (track as any).applyConstraints({ advanced: [{ torch: newTorch }] });
      setTorchOn(newTorch);
    } catch {
      alert("Torch not supported on this device/browser.");
    }
  }

  function handleScanned(payload: string) {
    const code = payload.startsWith("AP1|") ? payload.slice(4) : payload;
    const site = sites.find((s) => s.gateCode === code);
    if (!site) {
      setCameraError("Unknown QR code. Try manual entry.");
      return;
    }
    setSelectedSiteId(site.id);
    setSource("QR");
    setStep("confirm");
    stopCamera();
  }

  function handleManualSite(siteId: string) {
    setSelectedSiteId(siteId);
    setSource("MANUAL_SITE");
    setStep("confirm");
  }

  function handleManualCode() {
    const site = sites.find((s) => s.gateCode === manualCode.trim());
    if (!site) {
      setCameraError("Gate code not found.");
      return;
    }
    setSelectedSiteId(site.id);
    setSource("MANUAL_CODE");
    setStep("confirm");
  }

  async function captureGpsWithCountdown() {
    setCountdown(90);
    setIsMockGps(false);
    if (!navigator.geolocation) {
      setLocationMethod("MANUAL");
      setCountdown(null);
      return;
    }
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const remaining = Math.max(0, 90 - elapsed);
      setCountdown(remaining);
      if (remaining === 0) clearInterval(interval);
    }, 1000);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearInterval(interval);
        setCountdown(null);
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          capturedAt: new Date().toISOString(),
        });
        setLocationMethod("GPS");
        setIsMockGps(false);
      },
      () => {
        clearInterval(interval);
        setCountdown(null);
        setLocationMethod("MANUAL");
        setGps(undefined);
        setIsMockGps(false);
      },
      { enableHighAccuracy: true, timeout: 90000 },
    );
  }

  useEffect(() => {
    if (step === "confirm") {
      captureGpsWithCountdown();
      (async () => {
        const logs = await listLogs();
        const dup = isDuplicateWarning(
          { siteId: selectedSiteId, guardId: selectedGuardId ?? "", timestampUtc: new Date().toISOString() },
          logs,
        );
        setDuplicate(dup);
      })();
    }
  }, [step, selectedSiteId, selectedGuardId]);

  // Guard PIN verification via GuardLookupInput (requirePin).
  // onAuthenticate fires only after a valid 4-digit PIN is checked against pinSalt/pinHash.
  // onAuthenticate sets pinVerified=true and does NOT clear it; only an explicit
  // pick of a *different* guard ID clears it (see handleGuardChange).
  const handleGuardAuthenticated = useCallback((guardId: string, guard: Guard) => {
    justAuthenticatedGuardIdRef.current = guardId;
    setSelectedGuardId(guardId);
    setPinVerified(true);
    setPinVerifiedForGuardId(guardId);
    setVerifyError("");
    setPinConfirmationMsg(`✓ PIN Verified for ${guard.name}`);
  }, []);

  const handleGuardChange = useCallback((guardId: string | null) => {
    setSelectedGuardId(guardId ?? null);
    // Picking a different guard invalidates the PIN until it is re-verified.
    // Picking the same guard keeps the PIN verified. GuardLookupInput calls
    // onChange immediately after onAuthenticate with the SAME guard id, so we
    // must NOT clear the PIN there (handled via justAuthenticatedGuardIdRef).
    const justAuthed = justAuthenticatedGuardIdRef.current;
    justAuthenticatedGuardIdRef.current = null;
    if (justAuthed === guardId) {
      // Just authenticated this same guard — keep PIN verified.
    } else if (guardId === null || guardId !== pinVerifiedForGuardIdRef.current) {
      setPinVerified(false);
      setPinVerifiedForGuardId(null);
      setPinConfirmationMsg("");
    }
    setVerifyError("");
  }, []);

  async function save() {
    if (!selectedSite || !selectedGuard) return;
    setVerifyError("");
    const input = {
      siteId: selectedSiteId,
      guardId: selectedGuardId,
      timestampUtc: new Date().toISOString(),
      status,
      locationMethod,
      gps: locationMethod === "GPS" ? gps : undefined,
      manualLocation: locationMethod === "MANUAL" ? { label: manualLabel || "Not recorded" } : undefined,
      notes: notes.trim() || undefined,
      source,
    };
    const v = validateCheckInInput(input as any, sites, guards);
    if (!v.ok) {
      alert(v.errors.join("\n"));
      return;
    }

    // Wave A strict VERIFIED gate: QR scan + live GPS inside geofence + valid Guard PIN.
    const strict = evaluateStrictVerified({
      source,
      lat: locationMethod === "GPS" ? gps?.lat ?? null : null,
      lng: locationMethod === "GPS" ? gps?.lng ?? null : null,
      gpsTimestampUtc: locationMethod === "GPS" ? gps?.capturedAt ?? null : null,
      distanceFromSiteMeters: locationMethod === "GPS" ? distanceFromSiteMeters : null,
      site: selectedSite,
      isMockLocation: isMockGps,
      pinOk: pinVerified,
    });

    if (!pinVerified && source === "QR") {
      // PIN is mandatory for VERIFIED; prompt via GuardLookupInput requirePin flow.
      setVerifyError("Guard PIN must be verified before saving.");
      return;
    }

    const logInput = {
      ...input,
      verificationStatus: strict.verificationStatus,
      fraudFlags: strict.disqualifyingFlags,
    } as any;

    setSaving(true);
    try {
      await createCheckIn(logInput);
      setSuccessMsg(
        `Saved: ${selectedSite.name} • ${selectedGuard.name} • ${strict.verificationStatus}${strict.disqualifyingFlags.length ? ` (${strict.disqualifyingFlags.join(", ")})` : ""}`,
      );
      setStep("success");

      // Trigger sync when online (store-and-forward: row stays in outbox until pushed).
      if (isOnline()) {
        void syncNow().catch(() => {
          // Backoff is recorded per-row in cloudSync; next trigger retries.
        });
      }
    } catch (e: any) {
      alert(e?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function resetFlow() {
    setSelectedSiteId("");
    setNotes("");
    setStatus("ALL_CLEAR");
    setManualLabel("");
    setGps(undefined);
    setIsMockGps(false);
    setDuplicate(false);
    setVerifyError("");
    setStep("scan");
  }

  if (step === "success") {
    return (
      <div className="space-y-4">
        <ScreenHeader title="Patrol Check-In" description="Saved successfully." />
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="font-semibold text-emerald-900">{successMsg}</p>
          <p className="text-sm text-emerald-800 mt-1">Time: {new Date().toLocaleString()}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={resetFlow} className="flex-1 rounded-2xl bg-navy-900 text-white py-3 font-semibold min-h-[44px]">Scan next</button>
          <button onClick={() => window.location.hash = "#dashboard"} className="flex-1 rounded-2xl border border-slate-300 py-3 font-semibold min-h-[44px]">View dashboard</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ScreenHeader title="Patrol Check-In" description="Fast gate check-in with QR/manual fallback." />

      <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
        <GuardLookupInput
          label="Guard"
          siteId={selectedSiteId || undefined}
          value={selectedGuardId ?? null}
          requirePin={true}
          onAuthenticate={handleGuardAuthenticated}
          onChange={handleGuardChange}
        />
        {verifyError && <p className="text-sm text-red-600">{verifyError}</p>}
        {pinVerified && pinConfirmationMsg && (
          <p className="text-sm text-emerald-700 font-semibold">{pinConfirmationMsg}</p>
        )}
        <p className="text-xs text-slate-500">
          VERIFIED requires: camera QR scan + live GPS inside site geofence + verified 4-digit Guard PIN.
        </p>
      </div>

      {step === "scan" && (
        <>
          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-navy-950">Camera scan</p>
              <button onClick={toggleTorch} className="rounded-xl bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 min-h-[44px]">{torchOn ? "Torch ON" : "Torch OFF"}</button>
            </div>
            {cameraRunning ? (
              <video ref={videoRef} autoPlay playsInline className="w-full rounded-2xl bg-black aspect-video" />
            ) : (
              <div className="w-full rounded-2xl bg-slate-100 aspect-video flex items-center justify-center text-sm text-slate-500">
                Camera ready — tap Start camera to scan Gate QR
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={startCamera} className="flex-1 rounded-2xl bg-emerald-600 text-white py-2 font-semibold min-h-[44px]">Start camera</button>
              <button onClick={stopCamera} className="flex-1 rounded-2xl border border-slate-300 py-2 font-semibold min-h-[44px]">Stop</button>
            </div>
            {cameraError && <p className="text-sm text-red-600">{cameraError}</p>}
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="text-sm font-semibold text-navy-950">Manual site select</p>
            <select onChange={(e) => e.target.value && handleManualSite(e.target.value)} className="w-full rounded-2xl border border-slate-300 px-3 py-2">
              <option value="">Choose site</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <p className="text-xs text-red-600">Manual site pick saves as UNVERIFIED (requires supervisor approval).</p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <p className="text-sm font-semibold text-navy-950">Manual gate code</p>
            <div className="flex gap-2">
              <input value={manualCode} onChange={(e) => setManualCode(e.target.value)} className="flex-1 rounded-2xl border border-slate-300 px-3 py-2" placeholder="Gate code" />
              <button onClick={handleManualCode} className="rounded-2xl bg-navy-900 text-white px-4 py-2 font-semibold min-h-[44px]">Go</button>
            </div>
          </div>
        </>
      )}

      {step === "confirm" && selectedSite && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-navy-950">{selectedSite.name}</p>
              <p className="text-sm text-slate-600">{selectedSite.clientName} • {selectedSite.areaZone}</p>
            </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                source === 'QR' ? "bg-emerald-100 text-emerald-800" 
                : "bg-red-100 text-red-800"
              }`}>
                {source === 'QR' ? "Verified QR Scan" : "Manual / Unverified"}
              </span>
          </div>

          {selectedSite?.postOrders && (
             <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 space-y-2">
               <p className="font-semibold">Post Orders / Assignment Instructions</p>
               <p className="whitespace-pre-wrap">{selectedSite.postOrders}</p>
               <label className="flex items-center gap-2 text-xs font-semibold">
                 <input type="checkbox" checked={postOrdersVerified} onChange={(e) => setPostOrdersVerified(e.target.checked)} />
                 Post Orders Verified
               </label>
             </div>
           )}

          {duplicate && (
           <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
             Duplicate warning: same guard/site within 2 minutes. You can still save.
           </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-navy-950">Status</label>
            <div className="flex gap-2 mt-1">
              {(["ALL_CLEAR", "INCIDENT", "RELIEF_LATE"] as CheckInStatus[]).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatus(s)}
                  className={`flex-1 rounded-2xl py-2 text-sm font-semibold border min-h-[44px] ${status === s ? "bg-navy-900 text-white border-navy-900" : "border-slate-300"}`}
                >
                  {s.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>

          {(status === "INCIDENT" || status === "RELIEF_LATE") && (
            <div>
              <label className="block text-sm font-semibold text-navy-950">Notes (required)</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-2xl border border-slate-300 px-3 py-2" rows={3} />
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-navy-950">Location</label>
            <div className="flex gap-2 mt-1">
              <button onClick={() => setLocationMethod("GPS")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border min-h-[44px] ${locationMethod === "GPS" ? "bg-emerald-600 text-white border-emerald-600" : "border-slate-300"}`}>GPS</button>
              <button onClick={() => setLocationMethod("MANUAL")} className={`flex-1 rounded-2xl py-2 text-sm font-semibold border min-h-[44px] ${locationMethod === "MANUAL" ? "bg-emerald-600 text-white border-emerald-600" : "border-slate-300"}`}>Manual</button>
            </div>
            {countdown !== null && (
              <p className="text-xs text-amber-600 font-semibold mt-1">Stay at the post! GPS best-fix countdown: {countdown}s remaining…</p>
            )}
            {locationMethod === "GPS" && gps && (
              <p className="text-xs text-slate-600 mt-1">Lat {gps.lat.toFixed(5)}, Lng {gps.lng.toFixed(5)} (±{gps.accuracyMeters?.toFixed(0)}m)</p>
            )}
            {locationMethod === "MANUAL" && (
              <input value={manualLabel} onChange={(e) => setManualLabel(e.target.value)} placeholder="Location label" className="w-full rounded-2xl border border-slate-300 px-3 py-2 mt-2" />
            )}
            {locationMethod === "GPS" && selectedSite && distanceFromSiteMeters != null && (
              <p className="text-xs text-slate-600 mt-1">Distance from site: {distanceFromSiteMeters.toFixed(0)}m (geofence {selectedSite.geofenceRadiusMeters}m)</p>
            )}
          </div>

          <div className="flex gap-2">
            <button onClick={() => setStep("scan")} className="flex-1 rounded-2xl border border-slate-300 py-3 font-semibold min-h-[44px]">Back</button>
            <button onClick={save} disabled={saving || !selectedGuardId || !pinVerified} className="flex-1 rounded-2xl bg-navy-900 text-white py-3 font-semibold min-h-[44px] disabled:opacity-50 min-h-[44px]">
              {saving ? "Saving…" : "Save check-in"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
