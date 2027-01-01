import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { listSites, listGuards, createCheckIn, listLogs } from "../../storage/dataService";
import { createFacilityCheck } from "../../storage/repositories/facilityChecks";
import {
  FACILITY_CHECK_ITEMS,
  type FacilityCheckFlags,
  formatMaintenanceAlert,
  hasMaintenanceAlert,
} from "../../lib/facilityChecks";
import { ScreenHeader } from "../ScreenHeader";
import { GuardLookupInput } from "../common/GuardLookupInput";
import type { Site, Guard, CheckInStatus, CheckInSource, Checkpoint } from "../../types/domain";
import { isDuplicateWarning, validateCheckInInput } from "../../lib/validation";
import { haversineMeters, evaluateStrictVerified } from "../../lib/fraud";
import { checkMockLocation } from "../../lib/deviceIntegrity";
import { verifyGuardPin, isSupabaseAuthenticated, getAuthContext } from "../../lib/auth";
import { logFallbackPhoneArrival } from "../../lib/fallbackPhone";
import {
  PIN_MAX_WRONG_ATTEMPTS,
  getPinLockoutRemainingSec,
  recordFailedPinAttempt,
  clearPinAttempts,
  formatLockoutDuration,
} from "../../lib/pin";
import { isOnline, syncNow } from "../../storage/cloudSync";
import { supabase } from "../../lib/supabase";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { logAuditEvent } from "../../lib/audit";
import { recordClockIn } from "../../lib/roster";

const LAST_GUARD_KEY = "askaripulse:lastGuardKey";

type Step = "scan" | "confirm" | "success";

const CHECKPOINT_SCANNED_KEY = (guardId: string, siteId: string) => `askaripulse:checkpointScanned:${guardId}:${siteId}`;
const POST_ORDERS_ACK_KEY = (guardId: string, siteId: string) => `askaripulse:postOrdersAck:${guardId}:${siteId}`;

export interface PatrolCheckInProps {
  /** Pre-selected guard (e.g. when embedded in GuardPortal). */
  presetGuard?: Guard | null;
  /** True when the guard's PIN was already verified before opening check-in. */
  presetPinVerified?: boolean;
  /** Optional site to pre-select when starting a check-in. */
  presetSiteId?: string | null;
  /** Compact embedded mode (hides the screen header and dashboard redirect). */
  embedded?: boolean;
  /** Called after a check-in is saved successfully. */
  onSaved?: () => void;
}

export function PatrolCheckIn({
  presetGuard = null,
  presetPinVerified = false,
  presetSiteId = null,
  embedded = false,
  onSaved,
}: PatrolCheckInProps = {}) {
  const [sites, setSites] = useState<Site[]>([]);
  const [guards, setGuards] = useState<Guard[]>([]);
  const [selectedGuardId, setSelectedGuardId] = useState<string | null>(presetGuard?.id ?? null);
  const [pinVerified, setPinVerified] = useState(presetPinVerified);
  const [guardPin, setGuardPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [step, setStep] = useState<Step>("scan");
  const [selectedSiteId, setSelectedSiteId] = useState(presetSiteId ?? "");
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
  const [nfcSupported, setNfcSupported] = useState(false);
  const [nfcError, setNfcError] = useState("");
  const [nfcReading, setNfcReading] = useState(false);
  const [pinConfirmationMsg, setPinConfirmationMsg] = useState("");
  // Multi-checkpoint state (V4 Wave 1)
  const [scannedCheckpointIds, setScannedCheckpointIds] = useState<Set<string>>(new Set());
  const [outOfSequence, setOutOfSequence] = useState(false);
  const [checkpointScanMsg, setCheckpointScanMsg] = useState("");
  // Versioned post-orders acknowledgment per guard+site (V4 Wave 1)
  const [requirePostOrdersAck, setRequirePostOrdersAck] = useState(false);
  // Securitas-style Facility Care Checklist (V4.4.0)
  const [facilityPanelOpen, setFacilityPanelOpen] = useState(false);
  const [includeFacilityCheck, setIncludeFacilityCheck] = useState(false);
  const [facilityFlags, setFacilityFlags] = useState<FacilityCheckFlags>({
    generatorFuelOk: true,
    perimeterLightsOk: true,
    fireExtinguisherOk: true,
    waterTankOk: true,
    gateLocksOk: true,
  });
  const [maintenanceNote, setMaintenanceNote] = useState("");
  const [publishFacilityToClient, setPublishFacilityToClient] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    (async () => {
      const [s, g] = await Promise.all([listSites(), listGuards()]);
      setSites(s.filter((x) => x.active));
      setGuards(g.filter((x) => x.active));
      if (presetGuard) {
        setSelectedGuardId(presetGuard.id);
        setPinVerified(presetPinVerified);
      } else {
        // Restore last used guard
        const last = typeof localStorage !== "undefined" ? localStorage.getItem(LAST_GUARD_KEY) : null;
        if (last && g.some((x) => x.id === last)) setSelectedGuardId(last);
      }

      // Web NFC availability check (Chrome/Android WebView)
      try {
        const hasNdef = typeof (window as any).NDEFReader !== "undefined";
        setNfcSupported(hasNdef);
      } catch {
        setNfcSupported(false);
      }
    })();
  }, [presetGuard, presetPinVerified]);

  const selectedSite = useMemo(() => sites.find((s) => s.id === selectedSiteId), [sites, selectedSiteId]);
  const selectedGuard = useMemo(
    () => presetGuard && selectedGuardId === presetGuard.id ? presetGuard : guards.find((g) => g.id === selectedGuardId),
    [guards, selectedGuardId, presetGuard],
  );
  const selectedGuardHasPin = !!(
    selectedGuard &&
    (
      (isSupabaseAuthenticated() && isOnline()) ||
      (selectedGuard.pinHash &&
        selectedGuard.pinHash.length > 0 &&
        selectedGuard.pinSalt &&
        selectedGuard.pinSalt.length > 0)
    )
  );

  // Initialize multi-checkpoint + post-orders-ack state when site/guard selection changes (V4 Wave 1).
  useEffect(() => {
    if (!selectedSite || !selectedGuard) {
      setScannedCheckpointIds(new Set());
      setOutOfSequence(false);
      setCheckpointScanMsg("");
      setRequirePostOrdersAck(false);
            return;
    }
    // Default to a single main-gate checkpoint when none defined (existing sites work unchanged).
    const scannedKey = CHECKPOINT_SCANNED_KEY(selectedGuard.id, selectedSite.id);
    const ackKey = POST_ORDERS_ACK_KEY(selectedGuard.id, selectedSite.id);
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(scannedKey) : null;
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      const scanned = new Set<string>(parsed);
      setScannedCheckpointIds(scanned);
    } catch {
      setScannedCheckpointIds(new Set());
    }
    // Require fresh acknowledgment if the site has post orders and its
    // postOrdersVersion > last acknowledged version.
    const lastAcked = typeof localStorage !== "undefined"
      ? Number.parseInt(localStorage.getItem(ackKey) ?? "0", 10)
      : 0;
    setRequirePostOrdersAck(
      !!selectedSite.postOrders && (selectedSite.postOrdersVersion ?? 1) > lastAcked,
    );
    setOutOfSequence(false);
    setCheckpointScanMsg("");
  }, [selectedSite, selectedGuard]);

  // Distance from the live GPS fix to the selected site (only when site has valid coordinates).
  const distanceFromSiteMeters = useMemo(() => {
    if (!gps || !selectedSite || selectedSite.lat == null || selectedSite.lng == null) return null;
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

  async function verifyGateCodeRemotely(siteId: string, codeOrQr: string): Promise<boolean> {
    if (!supabase || !isSupabaseAuthenticated() || !isOnline()) return false;
    try {
      const { data, error } = await supabase.rpc("verify_site_gate_code", {
        p_site_id: siteId,
        p_code_or_qr: codeOrQr,
      });
      if (error) return false;
      if (typeof data === "boolean") return data;
      if (data && typeof data === "object") {
        return Boolean((data as any).ok ?? (data as any).valid ?? (data as any).verified ?? (data as any).match);
      }
      return false;
    } catch {
      return false;
    }
  }

  // Compute SHA-256 hash of "site.id:cleanedCode" for offline QR/gateCode matching.
  async function computeGateCodeHash(siteId: string, cleanedCode: string): Promise<string> {
    // Use native crypto when available (browser/Node), fallback to simple hash
    if (typeof crypto !== "undefined" && crypto.subtle) {
      try {
        const encoder = new TextEncoder();
        const data = encoder.encode(`${siteId}:${cleanedCode}`);
        const hashBuffer = await crypto.subtle.digest("SHA-256", data);
        return Array.from(new Uint8Array(hashBuffer))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } catch {}
    }
    // Fallback: simple deterministic hash (not cryptographically secure, but unique enough for match)
    let hash = 0;
    for (let i = 0; i < (siteId + cleanedCode).length; i++) {
      hash = ((hash << 5) - hash + (siteId + cleanedCode).charCodeAt(i)) | 0; // eslint-disable-line no-bitwise
    }
    return Math.abs(hash).toString(36);
  }

  async function findSiteByGateCodeOrQr(codeOrQr: string, rawCode: string): Promise<Site | undefined> {
    // Blocker #4: First match the scanned code against all local assigned sites
    // using gateCodeHash offline matching: SHA-256(${site.id}:${cleanedCode}).
    // This works 100% offline and across any number of sites with zero lockouts!
    const cleanedCode = codeOrQr.startsWith("AP1|") ? codeOrQr.slice(4) : codeOrQr;
    for (const s of sites) {
      if (s.gateCodeHash) {
        const localHash = await computeGateCodeHash(s.id, cleanedCode);
        if (s.gateCodeHash === localHash) return s;
      }
    }

    // If no local hash match, fall back to gateCode / gateQrPayload string match
    const localMatch = sites.find(
      (s) => (s.gateCode && s.gateCode === rawCode) || (s.gateQrPayload && s.gateQrPayload === rawCode)
    );
    if (localMatch) return localMatch;

    // If no local match, fall back to remote verification (only if online)
    if (!isOnline()) return undefined;

    const sitesWithoutCode = sites.filter((s) => !(s.gateCode && s.gateCode === rawCode) && !(s.gateQrPayload && s.gateQrPayload === rawCode));
    if (sitesWithoutCode.length === 0) return undefined;

    if (selectedSiteId) {
      const current = sitesWithoutCode.find((s) => s.id === selectedSiteId);
      if (current && (await verifyGateCodeRemotely(current.id, codeOrQr))) {
        return current;
      }
    }

    for (const candidate of sitesWithoutCode) {
      if (candidate.id === selectedSiteId) continue;
      if (await verifyGateCodeRemotely(candidate.id, codeOrQr)) {
        return candidate;
      }
    }
    return undefined;
  }

  async function handleScanned(payload: string) {
    const code = payload.startsWith("AP1|") ? payload.slice(4) : payload;

    // If a site is already selected, a scanned code may be a checkpoint QR for
    // that site's patrol route (V4 Wave 1).
    if (selectedSiteId && selectedSite) {
      const checkpoints = getOrderedCheckpoints(selectedSite);
      const cp = checkpoints.find((c) => c.code === code);
      if (cp) {
        recordCheckpointScan(cp);
        return;
      }
    }

    const site = await findSiteByGateCodeOrQr(payload, code);
    if (!site) {
      setCameraError("Unknown QR code. Try manual entry.");
      return;
    }
    setSelectedSiteId(site.id);
    setSource("QR");
    setStep("confirm");
    stopCamera();
  }

  /** Returns the site's ordered checkpoints, defaulting to a single main gate. */
  function getOrderedCheckpoints(site: Site): Checkpoint[] {
    return site.checkpoints?.length
      ? [...site.checkpoints].sort((a, b) => a.sequenceOrder - b.sequenceOrder)
      : [{ id: "cp-main-gate", code: "MAIN-GATE", label: "Main Gate", sequenceOrder: 1 }];
  }

  /** Records a checkpoint scan, enforcing sequence when enabled (V4 Wave 1). */
  function recordCheckpointScan(cp: Checkpoint) {
    if (!selectedGuard || !selectedSite) return;
    const checkpoints = getOrderedCheckpoints(selectedSite);
    const expectedIndex = scannedCheckpointIds.size; // next checkpoint index in order
    const expectedCp = checkpoints[expectedIndex];

    // Already scanned: ignore duplicate.
    if (scannedCheckpointIds.has(cp.id)) {
      setCheckpointScanMsg(`Already scanned: ${cp.label}.`);
      return;
    }

    // Sequence enforcement: must scan checkpoints in sequenceOrder.
    if (selectedSite.enforceOrder === true && expectedCp && cp.id !== expectedCp.id) {
      setOutOfSequence(true);
      setCheckpointScanMsg(`Out of sequence: expected "${expectedCp.label}" before "${cp.label}".`);
      logAuditEvent("CHECKPOINT_OUT_OF_SEQUENCE", {
        actor: selectedGuard.id,
        meta: { siteId: selectedSite.id, siteName: selectedSite.name, checkpointId: cp.id, checkpointLabel: cp.label, expectedCheckpoint: expectedCp.label },
      });
      return;
    }

    setScannedCheckpointIds((prev) => {
      const next = new Set(prev);
      next.add(cp.id);
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(CHECKPOINT_SCANNED_KEY(selectedGuard!.id, selectedSite!.id), JSON.stringify([...next]));
        }
      } catch {}
      return next;
    });
    setOutOfSequence(false);
    setCheckpointScanMsg(`✓ Scanned: ${cp.label} (${checkpoints.filter((c) => scannedCheckpointIds.has(c.id)).length} of ${checkpoints.length})`);
  }

  function handleManualSite(siteId: string) {
    setSelectedSiteId(siteId);
    setSource("MANUAL_SITE");
    setStep("confirm");
  }

  async function handleManualCode() {
    const trimmed = manualCode.trim();
    if (!trimmed) {
      setCameraError("Enter a gate code.");
      return;
    }
    const site = await findSiteByGateCodeOrQr(trimmed, trimmed);
    if (!site) {
      setCameraError("Gate code not found.");
      return;
    }
    setSelectedSiteId(site.id);
    setSource("MANUAL_CODE");
    setStep("confirm");
  }

  async function handleTapNfcTag() {
    if (nfcReading) return;
    if (!nfcSupported) {
      setNfcError("NFC not supported on this device/browser. Use Camera QR or manual entry instead.");
      return;
    }
    setNfcError("");
    setNfcReading(true);
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      ndef.onreading = (event: any) => {
        const records = event.message.records;
        for (const record of records) {
          const decoder = new TextDecoder();
          const payload = decoder.decode(record.data);
          if (payload.startsWith("AP1|")) {
            handleScanned(payload);
            return;
          }
        }
        setNfcError("NFC tag payload not recognized (expected AP1|<gateCode>).");
        setNfcReading(false);
      };
      setNfcError("Tap your NFC tag on the back of your phone now…");
    } catch (e: any) {
      setNfcError(`NFC failed: ${e?.message || "Unsupported device"}`);
      setNfcReading(false);
    }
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
        void checkMockLocation()
          .then((res) => setIsMockGps(res.isMock))
          .catch(() => setIsMockGps(false));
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

  const handleGuardChange = useCallback((guardId: string | null) => {
    setSelectedGuardId(guardId ?? null);
    setPinVerified(false);
    setGuardPin("");
    setPinError("");
    setPinConfirmationMsg("");
    setVerifyError("");
    setPostOrdersVerified(false);
  }, []);

  const needsPostOrdersAck = !!(selectedSite?.postOrders && requirePostOrdersAck && !postOrdersVerified);
  const saveDisabledReason = !selectedGuard
    ? "Choose a guard"
    : !selectedGuardHasPin && !pinVerified
      ? "No PIN set — ask your supervisor"
      : needsPostOrdersAck
        ? "Acknowledge Post Orders before saving"
        : !pinVerified && guardPin.length !== 4
          ? "Enter guard's 4-digit PIN to save"
          : null;

  async function save() {
    if (!selectedSite || !selectedGuard) return;
    setVerifyError("");
    setPinError("");

    // Versioned post-orders acknowledgment (V4 Wave 1).
    if (needsPostOrdersAck) {
      setVerifyError("Please acknowledge the updated Post Orders before saving this check-in.");
      return;
    }

    // Verify 4-digit Guard PIN right before saving (unless already pre-verified, e.g. GuardPortal).
    let pinOk = pinVerified;
    if (!pinOk) {
      if (!selectedGuardHasPin) {
        setPinError("No PIN set — ask your supervisor");
        return;
      }
      if (guardPin.length !== 4) {
        setPinError("Enter guard's 4-digit PIN to save");
        return;
      }
      const lockedSec = getPinLockoutRemainingSec(selectedGuard.id);
      if (lockedSec > 0) {
        const msg = `Too many wrong attempts. Try again in ${lockedSec}s.`;
        setPinError(msg);
        setVerifyError(msg);
        return;
      }
      pinOk = await verifyGuardPin(selectedGuard, guardPin);
      if (!pinOk) {
        const { wrongCount, lockedUntil, lockoutMs } = recordFailedPinAttempt(selectedGuard.id);
        const msg = lockedUntil
          ? `Too many wrong attempts (${wrongCount}/${PIN_MAX_WRONG_ATTEMPTS}). Locked out for ${formatLockoutDuration(lockoutMs ?? 0)}.`
          : `Wrong 4-digit PIN for this guard. (${wrongCount}/${PIN_MAX_WRONG_ATTEMPTS})`;
        setPinError(msg);
        setVerifyError(msg);
        return;
      }
      clearPinAttempts(selectedGuard.id);
      setPinVerified(true);
      setPinConfirmationMsg(`✓ PIN Verified for ${selectedGuard.name}`);
    }

    const isManualCheckIn = source === "MANUAL_SITE" || source === "MANUAL_CODE";
    if (isManualCheckIn && !notes.trim()) {
      setVerifyError("Manual site or gate-code check-ins require a written reason in Notes.");
      return;
    }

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

    let detectedMock = isMockGps;
    if (locationMethod === "GPS") {
      try {
        const integrity = await checkMockLocation();
        detectedMock = detectedMock || integrity.isMock;
        if (integrity.isMock !== isMockGps) setIsMockGps(integrity.isMock);
      } catch {
        // Keep current isMockGps value if check fails.
      }
    }

    // Wave A strict VERIFIED gate: QR scan + live GPS inside geofence + valid Guard PIN.
    const strict = evaluateStrictVerified({
      source,
      lat: locationMethod === "GPS" ? gps?.lat ?? null : null,
      lng: locationMethod === "GPS" ? gps?.lng ?? null : null,
      gpsTimestampUtc: locationMethod === "GPS" ? gps?.capturedAt ?? null : null,
      distanceFromSiteMeters: locationMethod === "GPS" ? distanceFromSiteMeters : null,
      site: selectedSite,
      isMockLocation: detectedMock,
      pinOk,
    });

    // Persist acknowledged post-orders version when acknowledged (V4 Wave 1).
    if (postOrdersVerified && selectedSite.postOrdersVersion) {
      try {
        const ackKey = POST_ORDERS_ACK_KEY(selectedGuard.id, selectedSite.id);
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(ackKey, String(selectedSite.postOrdersVersion));
        }
        setRequirePostOrdersAck(false);
      } catch {}
    }

    const logInput = {
      ...input,
      verificationStatus: strict.verificationStatus,
      fraudFlags: strict.disqualifyingFlags,
      // gateCodeOrQr = the scanned/entered gate code (from QR scan or manual entry)
      gateCodeOrQr: manualCode || selectedSite.gateQrPayload || selectedSite.gateCode || "",
      // guardPin = the guard's 4-digit PIN
      guardPin: guardPin,
    } as any;

    setSaving(true);
    try {
      const savedLog = await createCheckIn(logInput);
      try {
        await recordClockIn(
          selectedSite.id,
          selectedGuard.id,
          new Date(input.timestampUtc),
          savedLog.id,
        );
      } catch {
        // Non-fatal: check-in is already persisted even if roster clock-in fails.
      }
      const facilityAlert = hasMaintenanceAlert(facilityFlags);
      if (includeFacilityCheck || facilityAlert || maintenanceNote.trim().length > 0) {
        await createFacilityCheck({
          siteId: selectedSite.id,
          siteName: selectedSite.name,
          clientId: selectedSite.clientId,
          checkedById: selectedGuard.id,
          checkedByName: selectedGuard.name,
          ...facilityFlags,
          maintenanceNote: maintenanceNote.trim(),
          publishedToClient: publishFacilityToClient,
        });
      }
      setSuccessMsg(
        `Saved: ${selectedSite.name} • ${selectedGuard.name} • ${strict.verificationStatus}${strict.disqualifyingFlags.length ? ` (${strict.disqualifyingFlags.join(", ")})` : ""}${facilityAlert ? ` • ${formatMaintenanceAlert(facilityFlags)}` : ""}`,
      );
      setStep("success");
      onSaved?.();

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
    setSelectedSiteId(presetSiteId ?? "");
    setNotes("");
    setStatus("ALL_CLEAR");
    setManualLabel("");
    setGps(undefined);
    setIsMockGps(false);
    setDuplicate(false);
    setVerifyError("");
    setPinError("");
    if (!presetPinVerified) {
      setGuardPin("");
      setPinVerified(false);
      setPinConfirmationMsg("");
    }
    setPostOrdersVerified(false);
    setFacilityPanelOpen(false);
    setIncludeFacilityCheck(false);
    setFacilityFlags({
      generatorFuelOk: true,
      perimeterLightsOk: true,
      fireExtinguisherOk: true,
      waterTankOk: true,
      gateLocksOk: true,
    });
    setMaintenanceNote("");
    setPublishFacilityToClient(false);
    setStep("scan");
  }

  if (step === "success") {
    return (
      <div className="space-y-4">
        {!embedded && <ScreenHeader title="Patrol Check-In" description="Saved successfully." />}
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="font-semibold text-emerald-900">{successMsg}</p>
          <p className="text-sm text-emerald-800 mt-1">Time: {new Date().toLocaleString()}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={resetFlow} className="flex-1 rounded-2xl bg-navy-900 text-white py-3 font-semibold min-h-[44px]">Scan next</button>
          {!embedded && (
            <button onClick={() => window.location.hash = "#dashboard"} className="flex-1 rounded-2xl border border-slate-300 py-3 font-semibold min-h-[44px]">View dashboard</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!embedded && <ScreenHeader title="Patrol Check-In" description="Fast gate check-in with QR/manual fallback." />}

      {!presetGuard ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-2">
          <GuardLookupInput
            label="Guard"
            siteId={selectedSiteId || undefined}
            value={selectedGuardId ?? null}
            requirePin={false}
            onChange={handleGuardChange}
          />
          {selectedGuard && (
            <p className="text-xs text-slate-600">
              Selected: <span className="font-semibold text-navy-950">{selectedGuard.name}</span>
              {!selectedGuardHasPin && (
                <span className="ml-2 text-amber-700 font-semibold">No PIN set — ask your supervisor</span>
              )}
            </p>
          )}
          <p className="text-sm text-slate-600 leading-snug">
            VERIFIED requires: camera QR scan + live GPS inside site geofence + 4-digit Guard PIN.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 font-semibold">
          Checking in as {presetGuard.name} ({presetGuard.badgeForceId})
        </div>
      )}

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
              <video ref={videoRef} autoPlay playsInline className="w-full rounded-2xl bg-black aspect-video hidden" />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={startCamera} className="flex-1 min-h-[48px] rounded-2xl bg-emerald-600 text-white py-3 text-sm font-semibold">Start camera</button>
              <button type="button" onClick={stopCamera} className="flex-1 min-h-[48px] rounded-2xl border border-slate-300 py-3 text-sm font-semibold text-navy-950">Stop</button>
              {nfcSupported && (
                <button
                  type="button"
                  onClick={handleTapNfcTag}
                  disabled={nfcReading}
                  className={`flex-1 min-h-[48px] rounded-2xl bg-navy-950 text-white py-3 text-sm font-semibold disabled:opacity-50 ${nfcReading ? "opacity-70" : ""}`}
                >
                  {nfcReading ? "Reading NFC…" : "Tap NFC Tag"}
                </button>
              )}
            </div>
            {cameraError && <p className="text-sm text-red-700">{cameraError}</p>}
            {nfcSupported && nfcError && <p className="text-sm text-red-700">{nfcError}</p>}
            {!nfcSupported && (
              <p className="text-sm text-slate-600">NFC not supported on this device — use Camera QR or manual entry.</p>
            )}
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <label htmlFor="manual-site-select" className="block text-sm font-semibold text-navy-950">Manual site select</label>
            <select
              id="manual-site-select"
              onChange={(e) => e.target.value && handleManualSite(e.target.value)}
              className="w-full min-h-[48px] rounded-2xl border border-slate-300 bg-white px-3 py-3 text-sm text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="">Choose site</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <p className="text-sm text-red-700">Manual site pick — Scan QR to verify. Saves as UNVERIFIED until scanned.</p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
            <label htmlFor="manual-gate-code" className="block text-sm font-semibold text-navy-950">Manual gate code</label>
            <div className="flex items-center gap-2">
              <input
                id="manual-gate-code"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="min-w-0 flex-1 min-h-[48px] rounded-2xl border border-slate-300 px-3 py-3 text-sm text-navy-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                placeholder="Gate code"
              />
              <button
                type="button"
                onClick={handleManualCode}
                className="shrink-0 min-h-[48px] min-w-[60px] rounded-2xl bg-navy-950 text-white px-4 py-3 text-sm font-semibold hover:bg-navy-900"
              >
                Go
              </button>
            </div>
          </div>

          {!presetGuard && (
            <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4 space-y-2">
              <p className="text-sm font-semibold text-amber-950">Kabiriti Flash / SMS Fallback</p>
              <p className="text-xs text-amber-900">
                For walk-in posts without smartphones. Logs an UNVERIFIED arrival (source: FALLBACK_PHONE) and writes an OB entry.
              </p>
              <button
                type="button"
                disabled={!selectedGuardId || !selectedSiteId || saving}
                onClick={async () => {
                  const targetSite = sites.find((s) => s.id === selectedSiteId);
                  if (!targetSite || !selectedGuardId) return;
                  const targetGuard = guards.find((g) => g.id === selectedGuardId);
                  const auth = getAuthContext();
                  setSaving(true);
                  try {
                    await logFallbackPhoneArrival({
                      siteId: targetSite.id,
                      siteName: targetSite.name,
                      guardId: selectedGuardId,
                      guardName: targetGuard?.name,
                      loggedById: auth?.userId ?? auth?.membership?.role ?? "control-room",
                      loggedByName: auth?.email ?? auth?.membership?.role ?? "Control Room",
                      callerPhone: targetGuard?.personalPhone ?? targetGuard?.phone,
                    });
                    if (isOnline()) void syncNow().catch(() => {});
                    setSuccessMsg(`Kabiriti Flash / SMS arrival logged for ${targetSite.name} (UNVERIFIED + OB entry).`);
                    setStep("success");
                    onSaved?.();
                  } catch (err: any) {
                    setVerifyError(err?.message ?? "Failed to log fallback arrival.");
                  } finally {
                    setSaving(false);
                  }
                }}
                className="w-full min-h-[44px] rounded-2xl bg-amber-600 text-white px-4 py-2.5 text-sm font-semibold hover:bg-amber-700 disabled:opacity-40"
              >
                Log Kabiriti Flash / SMS Arrival
              </button>
            </div>
          )}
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

          {selectedSite && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-navy-950 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-sm">Patrol Route Progress</p>
                <span className="text-xs font-mono font-bold text-slate-700">
                  {scannedCheckpointIds.size} of {getOrderedCheckpoints(selectedSite).length} checkpoints scanned
                </span>
              </div>
              {outOfSequence && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm font-bold text-red-800">
                  OUT_OF_SEQUENCE — Checkpoints scanned out of sequence order.
                </div>
              )}
              {checkpointScanMsg && !outOfSequence && (
                <p className="text-sm text-emerald-800 font-semibold">{checkpointScanMsg}</p>
              )}
              <div className="space-y-1 pt-1">
                {getOrderedCheckpoints(selectedSite).map((cp) => {
                  const isScanned = scannedCheckpointIds.has(cp.id);
                  return (
                    <div key={cp.id} className="flex items-center justify-between text-sm bg-white px-2.5 py-2 rounded-lg border border-slate-200">
                      <span>#{cp.sequenceOrder} {cp.label} ({cp.code})</span>
                      <span className={`font-bold ${isScanned ? "text-emerald-700" : "text-slate-600"}`}>
                        {isScanned ? "✓ Scanned" : "Pending"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {selectedSite?.postOrders && (
             <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-navy-950 space-y-2">
               <p className="font-semibold">Post Orders / Assignment Instructions</p>
               <p className="whitespace-pre-wrap">{selectedSite.postOrders}</p>
               {requirePostOrdersAck ? (
                 <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                   Updated Post Orders (v{selectedSite.postOrdersVersion}) require fresh acknowledgment before check-in.
                 </div>
               ) : (
                 <div className="text-xs text-slate-600">Post Orders v{selectedSite.postOrdersVersion ?? 1} acknowledged.</div>
               )}
               <label className="flex items-center gap-2 text-xs font-semibold">
                 <input
                   type="checkbox"
                   checked={postOrdersVerified}
                   onChange={(e) => setPostOrdersVerified(e.target.checked)}
                   disabled={!requirePostOrdersAck}
                 />
                 {requirePostOrdersAck
                   ? "Acknowledge Updated Post Orders (v" + (selectedSite.postOrdersVersion ?? 1) + ")"
                   : "Post Orders Verified"}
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

          {(status === "INCIDENT" || status === "RELIEF_LATE" || source === "MANUAL_SITE" || source === "MANUAL_CODE") && (
            <div>
              <label className="block text-sm font-semibold text-navy-950">
                {source === "MANUAL_SITE" || source === "MANUAL_CODE"
                  ? "Manual check-in reason (required)"
                  : "Notes (required)"}
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  source === "MANUAL_SITE" || source === "MANUAL_CODE"
                    ? "Explain why QR scan was skipped (e.g. damaged sticker, camera fault)…"
                    : ""
                }
                className="w-full rounded-2xl border border-slate-300 px-3 py-2 h-24 max-h-32 resize-none"
                rows={3}
              />
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-slate-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setFacilityPanelOpen((open) => !open)}
              className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-navy-950 min-h-[44px]"
              aria-expanded={facilityPanelOpen}
            >
              <span>Facility Care Checklist (Generator, Lights, Fire, Water, Locks)</span>
              <span className="flex items-center gap-2">
                {hasMaintenanceAlert(facilityFlags) && (
                  <span className="rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-[10px] font-bold">
                    Maintenance Alert
                  </span>
                )}
                <span className="text-slate-500">{facilityPanelOpen ? "▲" : "▼"}</span>
              </span>
            </button>
            {facilityPanelOpen && (
              <div className="border-t border-slate-200 bg-white p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeFacilityCheck}
                    onChange={(e) => setIncludeFacilityCheck(e.target.checked)}
                  />
                  Record this facility check with check-in
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {FACILITY_CHECK_ITEMS.map((item) => {
                    const checked = facilityFlags[item.field];
                    return (
                      <label
                        key={item.field}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium cursor-pointer ${
                          checked
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                            : "border-amber-300 bg-amber-50 text-amber-900"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setIncludeFacilityCheck(true);
                              setFacilityFlags((prev) => ({ ...prev, [item.field]: e.target.checked }));
                            }}
                          />
                          {item.label}
                        </span>
                        <span className="text-[10px] font-bold uppercase">
                          {checked ? "OK" : "Alert"}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {hasMaintenanceAlert(facilityFlags) && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900" role="alert">
                    ⚠️ {formatMaintenanceAlert(facilityFlags)}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Maintenance Note (optional)
                  </label>
                  <textarea
                    value={maintenanceNote}
                    onChange={(e) => {
                      setIncludeFacilityCheck(true);
                      setMaintenanceNote(e.target.value);
                    }}
                    placeholder="Describe any fault, fuel level, or repair needed…"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    rows={2}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-navy-900">
                  <input
                    type="checkbox"
                    checked={publishFacilityToClient}
                    onChange={(e) => setPublishFacilityToClient(e.target.checked)}
                  />
                  Publish to Client Portal (Facility &amp; Safety Checks)
                </label>
              </div>
            )}
          </div>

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

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setStep("scan")}
                className="col-span-1 rounded-2xl border border-slate-300 px-4 py-3 font-semibold min-h-[44px] text-center"
              >
                Back
              </button>
              {!presetPinVerified && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={guardPin}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                    setGuardPin(digits);
                    setPinError("");
                    setVerifyError("");
                    if (digits.length < 4 && pinVerified) {
                      setPinVerified(false);
                      setPinConfirmationMsg("");
                    }
                  }}
                  placeholder="4-digit PIN"
                  aria-label="Guard 4-digit PIN"
                  disabled={!selectedGuard || !selectedGuardHasPin || saving}
                  className="col-span-1 w-full min-w-0 rounded-2xl border border-slate-300 px-3 py-3 text-center font-mono text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 disabled:opacity-60"
                />
              )}
            </div>
            <button
              type="button"
              onClick={save}
              disabled={saving || !!saveDisabledReason}
              className="w-full rounded-2xl bg-navy-900 text-white py-3 px-4 font-semibold min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? "Saving…" : "Save check-in"}
            </button>
            {saveDisabledReason && (
              <p className="text-xs font-medium text-amber-700 text-center" role="status">
                {saveDisabledReason}
              </p>
            )}
            {(pinError || verifyError) && (
              <p className="text-xs text-red-600 font-medium text-center">{pinError || verifyError}</p>
            )}
            {pinVerified && pinConfirmationMsg && (
              <p className="text-xs text-emerald-700 font-semibold text-center">{pinConfirmationMsg}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
