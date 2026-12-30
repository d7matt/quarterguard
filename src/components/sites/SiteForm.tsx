import { useState, useEffect, useRef } from "react";
import type { Site, SiteInput, Checkpoint } from "../../types/domain";
import { createSite, updateSite, listSites } from "../../storage/repositories/sites";
import { generateGateCode, makePayload } from "../../lib/qr";
import { supabase, isCloudConfigured } from "../../lib/supabase";
import { getAuthContext, isSupabaseAuthenticated } from "../../lib/auth";

interface ClientOption {
  clientId: string;
  label: string;
}

const DEFAULT_CHECKPOINT: Checkpoint[] = [
  { id: "cp-main-gate", code: "MAIN-GATE", label: "Main Gate", sequenceOrder: 1 },
];

export function SiteForm({ site, onSave, onCancel }: { site?: Site; onSave: () => void; onCancel: () => void }) {
  const [formData, setFormData] = useState<SiteInput>({
    name: site?.name || "",
    clientName: site?.clientName || "",
    clientId: site?.clientId || "",
    areaZone: site?.areaZone || "",
    checkInIntervalMinutes: site?.checkInIntervalMinutes || 30,
    gateCode: site?.gateCode || generateGateCode(),
    gateQrPayload: site?.gateQrPayload || "",
    active: site?.active ?? true,
    address: site?.address || "",
    notes: site?.notes || "",
    lat: site?.lat || 0.3475,
    lng: site?.lng || 32.5825,
    geofenceRadiusMeters: site?.geofenceRadiusMeters || 75,
    shiftStart: site?.shiftStart || "18:00",
    shiftEnd: site?.shiftEnd || "06:00",
    expectedIntervalMinutes: site?.expectedIntervalMinutes || 240,
    postType: site?.postType || "UNARMED",
    assignedWeaponSerial: site?.assignedWeaponSerial || "",
    assignedRounds: site?.assignedRounds || 10,
    dayShiftStart: site?.dayShiftStart || "06:00",
    nightShiftStart: site?.nightShiftStart || "18:00",
    paradeCutoffLocal: site?.paradeCutoffLocal || "18:15",
    requiredSpecialization: site?.requiredSpecialization || "UNARMED",
    postOrders: site?.postOrders || "",
    checkpoints: site?.checkpoints ?? (site ? [] : [...DEFAULT_CHECKPOINT]),
    enforceOrder: site?.enforceOrder ?? false,
    monthlyRateUgx: site?.monthlyRateUgx ?? 0,
    monthlyGuardWageCostUgx: site?.monthlyGuardWageCostUgx ?? 350000,
    monthlyKitOverheadUgx: site?.monthlyKitOverheadUgx ?? 35000,
  });

  // Auto-increment post-orders version whenever the post-orders text changes
  // (V4 Wave 1). Tracks the original version to detect changes.
  const [postOrdersVersion] = useState<number>(site?.postOrdersVersion ?? 1);
  const [originalPostOrders, setOriginalPostOrders] = useState<string>(site?.postOrders ?? "");

  const [error, setError] = useState<string | null>(null);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);

  useEffect(() => {
    let active = true;
    async function loadClients() {
      const merged = new Map<string, ClientOption>();
      try {
        const localSites = await listSites();
        for (const s of localSites) {
          if (s.clientId && s.clientId !== "comp-default") {
            merged.set(s.clientId, {
              clientId: s.clientId,
              label: s.clientName ? `${s.clientName} (${s.clientId.slice(0, 8)}…)` : s.clientId,
            });
          }
        }
      } catch {
        // Ignore local read error
      }

      if (supabase && isCloudConfigured() && isSupabaseAuthenticated()) {
        const companyId = getAuthContext()?.membership?.companyId;
        if (companyId) {
          try {
            const { data } = await supabase
              .from("user_memberships")
              .select("client_id, full_name")
              .eq("company_id", companyId)
              .eq("role", "CLIENT");
            for (const row of data ?? []) {
              if (row.client_id) {
                merged.set(String(row.client_id), {
                  clientId: String(row.client_id),
                  label: row.full_name
                    ? `${row.full_name} (${String(row.client_id).slice(0, 8)}…)`
                    : String(row.client_id),
                });
              }
            }
          } catch {
            // Non-fatal: keep local client options if offline or RLS blocks listing
          }
        }
      }

      if (active) setClientOptions(Array.from(merged.values()));
    }
    void loadClients();
    return () => {
      active = false;
    };
  }, []);

  // GPS best-fix countdown state (60 seconds, early accept after >= 3 readings)
  const [gpsReadings, setGpsReadings] = useState<{ lat: number; lng: number }[]>([]);
  const [gpsCountdown, setGpsCountdown] = useState<number | null>(null);
  const [isCapturingGps, setIsCapturingGps] = useState(false);
  const gpsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const collectedRef = useRef<{ lat: number; lng: number }[]>([]);

  useEffect(() => {
    // Track when postOrders text changes vs the original to auto-increment version on save.
    setOriginalPostOrders(site?.postOrders ?? "");
  }, [site]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = makePayload(formData.gateCode);
      const nextVersion = formData.postOrders !== originalPostOrders ? postOrdersVersion + 1 : postOrdersVersion;
      if (site) {
        // Editing site details must not silently change the QR.
        await updateSite(site.id, {
          name: formData.name,
          clientName: formData.clientName,
          clientId: formData.clientId.trim(),
          areaZone: formData.areaZone,
          checkInIntervalMinutes: formData.checkInIntervalMinutes,
          active: formData.active,
          address: formData.address,
          notes: formData.notes,
          postType: formData.postType,
          assignedWeaponSerial: formData.assignedWeaponSerial,
          assignedRounds: formData.assignedRounds,
          dayShiftStart: formData.dayShiftStart,
          nightShiftStart: formData.nightShiftStart,
          paradeCutoffLocal: formData.paradeCutoffLocal || "18:15",
          requiredSpecialization: formData.requiredSpecialization,
          postOrders: formData.postOrders,
          checkpoints: formData.checkpoints,
          enforceOrder: formData.enforceOrder,
          postOrdersVersion: nextVersion,
          monthlyRateUgx: formData.monthlyRateUgx,
          monthlyGuardWageCostUgx: formData.monthlyGuardWageCostUgx,
          monthlyKitOverheadUgx: formData.monthlyKitOverheadUgx,
          revision: site.revision + 1,
        });
      } else {
        await createSite({ ...formData, gateQrPayload: payload, postOrdersVersion: 1 });
      }
      onSave();
    } catch (err: any) {
      setError(err.message);
    }
  };

  /** Compute median lat/lng from collected GPS readings and apply to form data. */
  const applyMedianGps = () => {
    const readings = collectedRef.current;
    if (readings.length === 0) return;
    const lats = readings.map(r => r.lat).sort((a, b) => a - b);
    const lngs = readings.map(r => r.lng).sort((a, b) => a - b);
    const mid = Math.floor(lats.length / 2);
    setFormData(prev => ({ ...prev, lat: lats[mid], lng: lngs[mid] }));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm overflow-x-hidden max-w-full">
      <h2 className="text-lg font-semibold text-navy-950">{site ? "Edit Site Details" : "Add New Site"}</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div>
        <label className="block text-xs font-medium text-slate-700">Site Name *</label>
        <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full rounded-lg border p-2 text-sm" required />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Client Name *</label>
        <input type="text" value={formData.clientName} onChange={e => setFormData({...formData, clientName: e.target.value})} className="w-full rounded-lg border p-2 text-sm" required />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Client Account (clientId)</label>
        <select
          value={clientOptions.some((o) => o.clientId === formData.clientId) ? formData.clientId : ""}
          onChange={e => {
            const selected = clientOptions.find((o) => o.clientId === e.target.value);
            setFormData({
              ...formData,
              clientId: e.target.value,
              clientName: formData.clientName || (selected ? selected.label.split(" (")[0] : ""),
            });
          }}
          className="w-full rounded-lg border p-2 text-sm bg-white"
        >
          <option value="">— No linked client portal account —</option>
          {clientOptions.map((opt) => (
            <option key={opt.clientId} value={opt.clientId}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] text-slate-500">
          Links this site to a CLIENT login account so published logs, checks, and tickets sync end-to-end.
        </p>
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Area / Zone *</label>
        <input type="text" value={formData.areaZone} onChange={e => setFormData({...formData, areaZone: e.target.value})} className="w-full rounded-lg border p-2 text-sm" required />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Check-in Interval (5–1440 mins) *</label>
        <input type="number" value={formData.checkInIntervalMinutes} onChange={e => setFormData({...formData, checkInIntervalMinutes: parseInt(e.target.value) || 0})} min={5} max={1440} className="w-full rounded-lg border p-2 text-sm" required />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Gate Code (Read-only on edit)</label>
        <input type="text" value={formData.gateCode} readOnly className="w-full rounded-lg border bg-slate-100 p-2 text-sm font-mono text-slate-500" />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-700">Address / Notes</label>
        <input type="text" placeholder="Address or notes" value={formData.address || ""} onChange={e => setFormData({...formData, address: e.target.value})} className="w-full rounded-lg border p-2 text-sm" />
       </div>
       <div>
         <label className="block text-xs font-medium text-slate-700">Post Orders / Assignment Instructions</label>
         <textarea value={formData.postOrders || ""} onChange={e => setFormData({...formData, postOrders: e.target.value})} className="w-full rounded-lg border p-2 text-sm" rows={3} placeholder="Standing orders for this site..." />
      </div>

       <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 mb-4">
         <p className="text-xs font-semibold text-slate-700">Multi-Checkpoint Patrol Route (V4 Wave 1)</p>
         <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
           <input type="checkbox" checked={formData.enforceOrder === true} onChange={e => setFormData({...formData, enforceOrder: e.target.checked})} className="rounded border-slate-300" />
           Enforce ordered checkpoint scan (flag OUT_OF_SEQUENCE if scanned out of order)
         </label>
         <div className="space-y-1 mt-2">
           {formData.checkpoints?.map((cp, idx) => (
             <div key={cp.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
               <input
                 type="text"
                 value={cp.label}
                 onChange={e => setFormData({...formData, checkpoints: formData.checkpoints!.map((c, i) => i === idx ? {...c, label: e.target.value} : c)})}
                 placeholder="Label (e.g. Main Gate)"
                 className="min-w-0 w-full rounded-lg border p-2 text-sm"
               />
               <input
                 type="text"
                 value={cp.code}
                 onChange={e => setFormData({...formData, checkpoints: formData.checkpoints!.map((c, i) => i === idx ? {...c, code: e.target.value} : c)})}
                 placeholder="Code"
                 className="min-w-0 w-full rounded-lg border p-2 text-sm font-mono"
               />
               <input
                 type="number"
                 value={cp.sequenceOrder}
                 onChange={e => setFormData({...formData, checkpoints: formData.checkpoints!.map((c, i) => i === idx ? {...c, sequenceOrder: parseInt(e.target.value) || i + 1} : c)})}
                 min={1}
                 className="min-w-0 w-full rounded-lg border p-2 text-sm"
               />
               <button
                 type="button"
                 onClick={() => setFormData({...formData, checkpoints: formData.checkpoints!.filter((_, i) => i !== idx)})}
                 className="rounded-lg border border-rose-200 text-rose-600 px-2 py-1 text-xs hover:bg-rose-50"
               >
                 Remove
               </button>
             </div>
           ))}
           <button
             type="button"
             onClick={() => {
               const next = formData.checkpoints?.length ? Math.max(...formData.checkpoints.map(c => c.sequenceOrder)) + 1 : 1;
               setFormData({...formData, checkpoints: [...(formData.checkpoints || []), { id: `cp-${Date.now()}`, code: "", label: "", sequenceOrder: next }]});
             }}
             className="text-xs text-emerald-600 hover:underline"
           >
             + Add checkpoint
           </button>
         </div>
       </div>
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-semibold text-slate-700">Site GPS & Geofence</p>
        <div className="flex gap-2">
          <input type="number" step="0.000001" value={formData.lat} onChange={e => setFormData({...formData, lat: parseFloat(e.target.value) || 0})} className="min-w-0 w-full rounded-lg border p-2 text-sm" placeholder="Latitude" />
          <input type="number" step="0.000001" value={formData.lng} onChange={e => setFormData({...formData, lng: parseFloat(e.target.value) || 0})} className="min-w-0 w-full rounded-lg border p-2 text-sm" placeholder="Longitude" />
        </div>
        {/* GPS best-fix countdown with early-accept */}
        <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
          <p className="text-xs text-slate-600">
            Stay at the post! GPS best-fix countdown — collecting median GPS at the gate for a 75m geofence.
          </p>

          {!isCapturingGps && (
            <button
              type="button"
              onClick={async () => {
                if (!navigator.geolocation) { alert("Geolocation unavailable"); return; }
                collectedRef.current = [];
                setGpsReadings([]);
                setIsCapturingGps(true);
                setGpsCountdown(60);
                const startTime = Date.now();

                gpsTimerRef.current = setInterval(() => {
                  const elapsed = Math.floor((Date.now() - startTime) / 1000);
                  const remaining = Math.max(0, 60 - elapsed);
                  setGpsCountdown(remaining);
                  if (remaining === 0) {
                    clearInterval(gpsTimerRef.current!);
                    gpsTimerRef.current = null;
                    applyMedianGps();
                    setIsCapturingGps(false);
                    setGpsCountdown(null);
                  }
                }, 1000);

                const captureLoop = async () => {
                  while (isCapturingGps && collectedRef.current.length < 60) {
                    try {
                      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
                        navigator.geolocation!.getCurrentPosition(
                          resolve,
                          reject,
                          { enableHighAccuracy: true, timeout: 8000 },
                        );
                      });
                      collectedRef.current.push({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                      setGpsReadings([...collectedRef.current]);
                    } catch {
                      // skip failed reads, keep collecting
                    }
                  }
                  if (!isCapturingGps) return;
                  applyMedianGps();
                  setIsCapturingGps(false);
                  setGpsCountdown(null);
                };
                captureLoop();
              }}
              disabled={isCapturingGps}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm ${isCapturingGps ? "bg-slate-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700"}`}
            >
              {isCapturingGps ? "Capturing GPS…" : "Capture Site GPS (best-fix countdown)"}
            </button>
          )}

          {gpsCountdown !== null && (
            <div className="flex gap-2 items-center">
              <span className="text-xs font-semibold text-amber-700">
                {gpsCountdown}s remaining · {gpsReadings.length} reading(s) collected
              </span>
              {gpsReadings.length >= 3 && (
                <button
                  type="button"
                  onClick={() => {
                    clearInterval(gpsTimerRef.current!);
                    gpsTimerRef.current = null;
                    applyMedianGps();
                    setIsCapturingGps(false);
                    setGpsCountdown(null);
                  }}
                  className="rounded-lg bg-navy-950 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-navy-900"
                >
                  Use Current GPS Fix Now
                </button>
              )}
            </div>
          )}
          
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-700">Geofence radius (50–250m)</label>
              <input type="number" min={50} max={250} value={formData.geofenceRadiusMeters} onChange={e => setFormData({...formData, geofenceRadiusMeters: parseInt(e.target.value) || 75})} className="w-full rounded-lg border p-2 text-sm" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">Shift start</label>
            <input type="time" value={formData.shiftStart} onChange={e => setFormData({...formData, shiftStart: e.target.value})} className="w-full rounded-lg border p-2 text-sm min-w-0" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Shift end</label>
            <input type="time" value={formData.shiftEnd} onChange={e => setFormData({...formData, shiftEnd: e.target.value})} className="w-full rounded-lg border p-2 text-sm min-w-0" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Parade Cutoff Time</label>
            <input type="time" value={formData.paradeCutoffLocal || "18:15"} onChange={e => setFormData({...formData, paradeCutoffLocal: e.target.value || "18:15"})} className="w-full rounded-lg border p-2 text-sm min-w-0" />
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
          <label className="block text-xs font-medium text-slate-700">Post Armament Type</label>
          <div className="flex gap-4">
            <label className="flex items-center gap-1.5 text-sm">
              <input type="radio" name="postType" checked={formData.postType === "UNARMED"} onChange={() => setFormData({...formData, postType: "UNARMED"})} />
              Unarmed Post
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="radio" name="postType" checked={formData.postType === "ARMED"} onChange={() => setFormData({...formData, postType: "ARMED"})} />
              Armed Post
            </label>
          </div>
          {formData.postType === "ARMED" && (
            <div className="grid grid-cols-2 gap-2 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Assigned Firearm Serial</label>
                <input type="text" placeholder="e.g. UG-AK47-7721" value={formData.assignedWeaponSerial || ""} onChange={e => setFormData({...formData, assignedWeaponSerial: e.target.value})} className="w-full rounded-lg border p-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Expected Rounds</label>
                <input type="number" min={1} value={formData.assignedRounds ?? 10} onChange={e => setFormData({...formData, assignedRounds: parseInt(e.target.value) || 10})} className="w-full rounded-lg border p-2 text-sm" />
              </div>
            </div>
          )}
        </div>
        <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
          <label className="block text-xs font-medium text-slate-700">Required Guard Specialization</label>
          <select
            value={formData.requiredSpecialization || 'UNARMED'}
            onChange={(e) => setFormData({ ...formData, requiredSpecialization: e.target.value as any })}
            className="w-full rounded-lg border p-2 text-sm bg-transparent"
          >
            <option value="UNARMED">Unarmed (Standard)</option>
            <option value="ARMED">Armed</option>
            <option value="K9_HANDLER">K9 Handler</option>
            <option value="VIP_CPO">VIP CPO</option>
            <option value="ESCORT_CIT">Escort CIT</option>
            <option value="EVENT_STEWARD">Event Steward</option>
          </select>
        </div>
        <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
          <p className="text-xs font-semibold text-slate-700">Contract Economics (UGX / Month)</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Monthly Contract Rate</label>
              <input
                type="number"
                min={0}
                value={formData.monthlyRateUgx ?? 0}
                onChange={(e) => setFormData({ ...formData, monthlyRateUgx: Math.max(0, parseInt(e.target.value) || 0) })}
                className="w-full rounded-lg border p-2 text-sm"
                placeholder="e.g. 1500000"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Guard Wage Cost</label>
              <input
                type="number"
                min={0}
                value={formData.monthlyGuardWageCostUgx ?? 350000}
                onChange={(e) => setFormData({ ...formData, monthlyGuardWageCostUgx: Math.max(0, parseInt(e.target.value) || 0) })}
                className="w-full rounded-lg border p-2 text-sm"
                placeholder="350000"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kit Overhead / Site</label>
              <input
                type="number"
                min={0}
                value={formData.monthlyKitOverheadUgx ?? 35000}
                onChange={(e) => setFormData({ ...formData, monthlyKitOverheadUgx: Math.max(0, parseInt(e.target.value) || 0) })}
                className="w-full rounded-lg border p-2 text-sm"
                placeholder="35000"
              />
            </div>
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 pt-2">
        <input type="checkbox" checked={formData.active} onChange={e => setFormData({...formData, active: e.target.checked})} className="rounded border-slate-300" />
        <span className="text-sm font-medium text-slate-700">Active Site</span>
      </label>
      <div className="flex gap-2 pt-2">
        <button type="submit" className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white">Save Site</button>
        <button type="button" onClick={onCancel} className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
      </div>
    </form>
  );
}
