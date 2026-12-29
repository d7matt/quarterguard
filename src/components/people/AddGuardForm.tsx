import { useState } from "react";
import { createGuard, updateGuard, setGuardSecrets } from "../../storage/repositories/guards";
import { hashGuardPin } from "../../lib/pin";
import { getAuthContext } from "../../lib/auth";
import type { GuardRole, GuardSpecialization } from "../../types/domain";

/** Adds a staff member. The PIN is set afterwards on the person's card. */
export function AddGuardForm({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  const [role, setRole] = useState<GuardRole>("GUARD");
  const [specialization, setSpecialization] = useState<GuardSpecialization>("UNARMED");
  const [policeVettingStatus, setPoliceVettingStatus] = useState<"PENDING" | "VERIFIED" | "EXPIRED">("PENDING");
  const [vettingExpiryDate, setVettingExpiryDate] = useState("");
  const [trainingCompleted, setTrainingCompleted] = useState(false);
  const [standbyAvailable, setStandbyAvailable] = useState(false);
  const [personalPhone, setPersonalPhone] = useState("");
  const [pin, setPin] = useState("");
  const [nin, setNin] = useState("");
  const [nssfNumber, setNssfNumber] = useState("");
  const [message, setMessage] = useState("");

  const add = async () => {
    try {
      const trimmedPin = pin.trim();
      if (trimmedPin && !/^\d{4}$/.test(trimmedPin)) {
        setMessage("PIN must be exactly 4 digits.");
        return;
      }
      const created = await createGuard({
        name: name.trim(),
        badgeForceId: badge.trim(),
        role,
        specialization,
        policeVettingStatus,
        vettingExpiryDate: vettingExpiryDate || undefined,
        trainingCompleted,
        standbyAvailable,
        personalPhone: personalPhone.trim() || undefined,
        nin: nin.trim() || undefined,
        nssfNumber: nssfNumber.trim() || undefined,
        // The database only lets most roles save guards in their own region.
        regionId: getAuthContext()?.membership?.regionId ?? undefined,
      });
      if (trimmedPin || nin.trim() || nssfNumber.trim()) {
        let pinHash: string | undefined;
        let pinSalt: string | undefined;
        if (trimmedPin) {
          const hashed = await hashGuardPin(trimmedPin);
          pinHash = hashed.pinHash;
          pinSalt = hashed.pinSalt;
          // Save local PBKDF2 hash/salt for offline verification of a newly created unsynced guard.
          await updateGuard(created.id, { pinHash, pinSalt });
        }
        const res = await setGuardSecrets(created.id, {
          pinHash,
          pinSalt,
          nin: nin.trim() || undefined,
          nssfNumber: nssfNumber.trim() || undefined,
        });
        if (!res.ok) {
          setMessage(`Guard saved locally, but secrets RPC failed: ${res.error ?? "unknown error"}`);
          onAdded();
          return;
        }
      }
      setName("");
      setBadge("");
      setSpecialization("UNARMED");
      setPoliceVettingStatus("PENDING");
      setVettingExpiryDate("");
      setTrainingCompleted(false);
      setStandbyAvailable(false);
      setPersonalPhone("");
      setPin("");
      setNin("");
      setNssfNumber("");
      setMessage("");
      onAdded();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not add this person.");
    }
  };

  const field = "w-full min-h-12 border border-slate-300 rounded-xl px-3 bg-white";
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
      <h3 className="font-bold">Add staff member</h3>
      <input className={field} placeholder="Full name" aria-label="Full name" value={name} onChange={(e) => setName(e.target.value)} />
      <input className={field} placeholder="Force number" aria-label="Force number" value={badge} onChange={(e) => setBadge(e.target.value)} />
      <input
        className={field}
        type="tel"
        placeholder="Personal / MoMo Phone (077... / 070...)"
        aria-label="Personal / MoMo Phone"
        value={personalPhone}
        onChange={(e) => setPersonalPhone(e.target.value)}
      />
      <select className={field} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as GuardRole)}>
        <option value="GUARD">Guard</option>
        <option value="SUPERVISOR">Supervisor</option>
        <option value="DUTY_OFFICER">Duty officer</option>
      </select>
      <select
        className={field}
        aria-label="Specialization"
        value={specialization}
        onChange={(e) => setSpecialization(e.target.value as GuardSpecialization)}
      >
        <option value="UNARMED">Unarmed</option>
        <option value="ARMED">Armed</option>
        <option value="K9_HANDLER">K9 Handler</option>
        <option value="VIP_CPO">VIP CPO</option>
        <option value="ESCORT_CIT">Escort CIT</option>
        <option value="EVENT_STEWARD">Event Steward</option>
      </select>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block text-xs font-semibold text-slate-600">
          Police Vetting Status
          <select
            className={`${field} mt-1`}
            aria-label="Police vetting status"
            value={policeVettingStatus}
            onChange={(e) => setPoliceVettingStatus(e.target.value as "PENDING" | "VERIFIED" | "EXPIRED")}
          >
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
            <option value="EXPIRED">Expired</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Vetting Expiry Date
          <input
            type="date"
            className={`${field} mt-1`}
            aria-label="Vetting expiry date"
            value={vettingExpiryDate}
            onChange={(e) => setVettingExpiryDate(e.target.value)}
          />
        </label>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          className={field}
          type="password"
          maxLength={4}
          placeholder="4-digit PIN (optional)"
          aria-label="4-digit PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
        />
        <input
          className={field}
          placeholder="NIN (optional)"
          aria-label="NIN"
          value={nin}
          onChange={(e) => setNin(e.target.value)}
        />
        <input
          className={field}
          placeholder="NSSF number (optional)"
          aria-label="NSSF number"
          value={nssfNumber}
          onChange={(e) => setNssfNumber(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap gap-4 py-1 text-sm text-slate-700">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={trainingCompleted}
            onChange={(e) => setTrainingCompleted(e.target.checked)}
            className="h-4 w-4 rounded text-emerald-600"
          />
          Training completed
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={standbyAvailable}
            onChange={(e) => setStandbyAvailable(e.target.checked)}
            className="h-4 w-4 rounded text-emerald-600"
          />
          Available for standby
        </label>
      </div>
      <button type="button" onClick={() => void add()} className="w-full min-h-12 rounded-xl bg-slate-900 text-white font-bold">
        Add person
      </button>
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    </div>
  );
}
