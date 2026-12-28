import { useState } from "react";
import { createGuard } from "../../storage/repositories/guards";
import { getAuthContext } from "../../lib/auth";
import type { GuardRole, GuardSpecialization } from "../../types/domain";

/** Adds a staff member. The PIN is set afterwards on the person's card. */
export function AddGuardForm({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState("");
  const [badge, setBadge] = useState("");
  const [role, setRole] = useState<GuardRole>("GUARD");
  const [specialization, setSpecialization] = useState<GuardSpecialization>("UNARMED");
  const [message, setMessage] = useState("");

  const add = async () => {
    try {
      await createGuard({
        name: name.trim(),
        badgeForceId: badge.trim(),
        role,
        specialization,
        // The database only lets most roles save guards in their own region.
        regionId: getAuthContext()?.membership?.regionId ?? undefined,
      });
      setName("");
      setBadge("");
      setSpecialization("UNARMED");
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
      <button type="button" onClick={() => void add()} className="w-full min-h-12 rounded-xl bg-slate-900 text-white font-bold">
        Add person
      </button>
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    </div>
  );
}
