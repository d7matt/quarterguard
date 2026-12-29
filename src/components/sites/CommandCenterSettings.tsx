import { useEffect, useState } from "react";
import { getDatabase } from "../../storage/dataService";
import { getAuthContext, isSupabaseAuthenticated } from "../../lib/auth";
import { supabase, isCloudConfigured } from "../../lib/supabase";
import { createId } from "../../lib/id";
import {
  getOpsManagerPhone,
  getCommandCenterPhone2,
  getCommandCenterPhone3,
  setCommandCenterPhones,
} from "../../lib/whatsapp";
import * as map from "../../storage/cloudMapping";
import type { Region, Zone } from "../../types/domain";
import { ScreenHeader } from "../ScreenHeader";
import { BackupRestorePanel } from "./BackupRestorePanel";

export function CommandCenterSettings() {
  const [opsManagerPhone, setOpsManagerPhoneLocal] = useState(getOpsManagerPhone());
  const [commandCenterPhone2, setCommandCenterPhone2Local] = useState(getCommandCenterPhone2());
  const [commandCenterPhone3, setCommandCenterPhone3Local] = useState(getCommandCenterPhone3());
  const [regions, setRegions] = useState<Region[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [newRegionName, setNewRegionName] = useState("");
  const [newZoneName, setNewZoneName] = useState("");
  const [newZoneRegionId, setNewZoneRegionId] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const authCtx = getAuthContext();
  const authRole = authCtx?.membership?.role;
  const companyId = authCtx?.membership?.companyId;
  const canEditCommandCenter =
    !isSupabaseAuthenticated() || authRole === "DIRECTOR" || authRole === "REGIONAL_MANAGER";

  useEffect(() => {
    (async () => {
      const db = await getDatabase();
      const [regs, zns] = await Promise.all([db.regions.toArray(), db.zones.toArray()]);
      setRegions(regs);
      setZones(zns);
      if (regs.length > 0) {
        setNewZoneRegionId((prev) => prev || regs[0].id);
      }
    })();
  }, []);

  async function handleSaveCommandCenterNumbers() {
    setStatusMsg(null);
    setErrorMsg(null);

    const savedLocal = setCommandCenterPhones({
      dutyOfficerPhone: opsManagerPhone,
      commandCenterPhone2,
      commandCenterPhone3,
    });
    if (!savedLocal) {
      setErrorMsg("One or more phone numbers look invalid. Use format like +2567xxxxxxxx (at least 8 digits).");
      return;
    }

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && companyId) {
      setSaving(true);
      try {
        const { error } = await supabase
          .from("companies")
          .update({
            duty_officer_phone: opsManagerPhone.trim() || null,
            command_center_phone_2: commandCenterPhone2.trim() || null,
            command_center_phone_3: commandCenterPhone3.trim() || null,
          })
          .eq("id", companyId);
        if (error) {
          setErrorMsg(`Saved on this phone, but server save failed: ${error.message}`);
          return;
        }
        setStatusMsg("Command Center #1–#3 numbers saved to phone and server.");
      } catch (err) {
        setErrorMsg(`Saved on this phone, but server save failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setSaving(false);
      }
      return;
    }

    setStatusMsg("Command Center #1–#3 numbers saved on this phone.");
  }

  async function handleSaveRegionManager(reg: Region) {
    setStatusMsg(null);
    setErrorMsg(null);
    const db = await getDatabase();
    const updated: Region = { ...reg, updatedAt: new Date().toISOString() };
    await db.regions.put(updated);
    setRegions((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && companyId) {
      try {
        const { error } = await supabase
          .from("regions")
          .upsert(map.regionToRow(updated, companyId), { onConflict: "id" });
        if (error) {
          setErrorMsg(`Saved Regional Manager locally, but server save failed: ${error.message}`);
          return;
        }
        setStatusMsg(`Saved Regional Manager for ${reg.name} to phone and server.`);
      } catch (err) {
        setErrorMsg(`Saved Regional Manager locally, but server save failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    setStatusMsg(`Saved Regional Manager for ${reg.name}.`);
  }

  async function handleAddRegion() {
    const name = newRegionName.trim();
    if (!name) return;
    setStatusMsg(null);
    setErrorMsg(null);
    const db = await getDatabase();
    const activeCompanyId = companyId ?? "comp-local";
    const created: Region = {
      id: createId(),
      companyId: activeCompanyId,
      name,
      regionalManagerName: "",
      regionalManagerPhone: "",
      updatedAt: new Date().toISOString(),
    };
    await db.regions.put(created);
    setRegions((prev) => [...prev, created]);
    setNewZoneRegionId((prev) => prev || created.id);
    setNewRegionName("");

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && companyId) {
      try {
        const { error } = await supabase
          .from("regions")
          .upsert(map.regionToRow(created, companyId), { onConflict: "id" });
        if (error) {
          setErrorMsg(`Region "${name}" saved locally, but server save failed: ${error.message}`);
          return;
        }
      } catch (err) {
        setErrorMsg(`Region "${name}" saved locally, but server save failed: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
    setStatusMsg(`Added region ${name}.`);
  }

  async function handleSaveZoneManager(z: Zone) {
    setStatusMsg(null);
    setErrorMsg(null);
    const db = await getDatabase();
    const updated: Zone = { ...z, updatedAt: new Date().toISOString() };
    await db.zones.put(updated);
    setZones((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && companyId) {
      try {
        const { error } = await supabase
          .from("zones")
          .upsert(map.zoneToRow(updated, companyId), { onConflict: "id" });
        if (error) {
          setErrorMsg(`Saved Division/District Manager locally, but server save failed: ${error.message}`);
          return;
        }
        setStatusMsg(`Saved Division/District Manager for ${z.name} to phone and server.`);
      } catch (err) {
        setErrorMsg(`Saved Division/District Manager locally, but server save failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    setStatusMsg(`Saved Division/District Manager for ${z.name}.`);
  }

  async function handleAddZone() {
    const name = newZoneName.trim();
    if (!name || !newZoneRegionId) return;
    setStatusMsg(null);
    setErrorMsg(null);
    const db = await getDatabase();
    const activeCompanyId = companyId ?? "comp-local";
    const created: Zone = {
      id: createId(),
      companyId: activeCompanyId,
      regionId: newZoneRegionId,
      name,
      managerName: "",
      managerPhone: "",
      updatedAt: new Date().toISOString(),
    };
    await db.zones.put(created);
    setZones((prev) => [...prev, created]);
    setNewZoneName("");

    if (supabase && isCloudConfigured() && isSupabaseAuthenticated() && companyId) {
      try {
        const { error } = await supabase
          .from("zones")
          .upsert(map.zoneToRow(created, companyId), { onConflict: "id" });
        if (error) {
          setErrorMsg(`Division "${name}" saved locally, but server save failed: ${error.message}`);
          return;
        }
      } catch (err) {
        setErrorMsg(`Division "${name}" saved locally, but server save failed: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
    setStatusMsg(`Added division ${name}.`);
  }

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Command Center & Escalation Contacts"
        description="3-number Command Center routing plus Region and Division/District Manager CC contacts."
      />

      <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
        <div>
          <p className="font-semibold text-navy-950">Command Center Contact Settings (3-Number Routing)</p>
          <p className="text-xs text-slate-500">
            SOS, missed welfare checks, and critical exceptions route to Command Center #1 by default, with CC to the site&apos;s Division/District and Regional Managers.
          </p>
        </div>

        {!canEditCommandCenter && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            View only: only Directors or Regional Managers can update Command Center routing numbers.
          </p>
        )}

        <div className="space-y-3">
          <label htmlFor="cc-phone-1" className="block text-sm font-semibold text-slate-700">
            Command Center #1 (Primary Default)
            <input
              id="cc-phone-1"
              disabled={!canEditCommandCenter}
              value={opsManagerPhone}
              onChange={(e) => setOpsManagerPhoneLocal(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="mt-1 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-3 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </label>
          <label htmlFor="cc-phone-2" className="block text-sm font-semibold text-slate-700">
            Command Center #2 (Backup)
            <input
              id="cc-phone-2"
              disabled={!canEditCommandCenter}
              value={commandCenterPhone2}
              onChange={(e) => setCommandCenterPhone2Local(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="mt-1 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-3 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </label>
          <label htmlFor="cc-phone-3" className="block text-sm font-semibold text-slate-700">
            Command Center #3 (Backup)
            <input
              id="cc-phone-3"
              disabled={!canEditCommandCenter}
              value={commandCenterPhone3}
              onChange={(e) => setCommandCenterPhone3Local(e.target.value)}
              placeholder="+2567xxxxxxxx"
              className="mt-1 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-3 text-sm font-medium text-navy-950 disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </label>
        </div>

        {canEditCommandCenter && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveCommandCenterNumbers()}
            className="w-full min-h-[48px] rounded-2xl bg-navy-950 text-white py-3 text-sm font-semibold hover:bg-navy-900 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save Command Center Numbers"}
          </button>
        )}

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Regional Managers (Automatic CC)</p>
          {regions.length === 0 && (
            <p className="text-sm text-slate-600">No regions configured yet.</p>
          )}
          {regions.map((reg) => (
            <div key={reg.id} className="rounded-2xl bg-slate-50 p-3 space-y-2">
              <p className="text-xs font-semibold text-navy-950">{reg.name}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  disabled={!canEditCommandCenter}
                  value={reg.regionalManagerName ?? ""}
                  onChange={(e) =>
                    setRegions((prev) =>
                      prev.map((r) => (r.id === reg.id ? { ...r, regionalManagerName: e.target.value } : r)),
                    )
                  }
                  placeholder="Regional Manager name"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  disabled={!canEditCommandCenter}
                  value={reg.regionalManagerPhone ?? ""}
                  onChange={(e) =>
                    setRegions((prev) =>
                      prev.map((r) => (r.id === reg.id ? { ...r, regionalManagerPhone: e.target.value } : r)),
                    )
                  }
                  placeholder="+2567xxxxxxxx"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              {canEditCommandCenter && (
                <button
                  type="button"
                  onClick={() => void handleSaveRegionManager(reg)}
                  className="rounded-xl bg-slate-800 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Save Region Contact
                </button>
              )}
            </div>
          ))}
          {canEditCommandCenter && (
            <div className="flex gap-2">
              <input
                value={newRegionName}
                onChange={(e) => setNewRegionName(e.target.value)}
                placeholder="Add region (e.g. Central Region)"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleAddRegion()}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                + Region
              </button>
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">District / Division Managers (Automatic CC)</p>
          {zones.length === 0 && (
            <p className="text-xs text-slate-600">No districts/divisions configured yet.</p>
          )}
          {zones.map((z) => (
            <div key={z.id} className="rounded-2xl bg-slate-50 p-3 space-y-2">
              <p className="text-xs font-semibold text-navy-950">{z.name}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  disabled={!canEditCommandCenter}
                  value={z.managerName ?? ""}
                  onChange={(e) =>
                    setZones((prev) =>
                      prev.map((item) => (item.id === z.id ? { ...item, managerName: e.target.value } : item)),
                    )
                  }
                  placeholder="Division/District Manager name"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  disabled={!canEditCommandCenter}
                  value={z.managerPhone ?? ""}
                  onChange={(e) =>
                    setZones((prev) =>
                      prev.map((item) => (item.id === z.id ? { ...item, managerPhone: e.target.value } : item)),
                    )
                  }
                  placeholder="+2567xxxxxxxx"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              {canEditCommandCenter && (
                <button
                  type="button"
                  onClick={() => void handleSaveZoneManager(z)}
                  className="rounded-xl bg-slate-800 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Save Division Contact
                </button>
              )}
            </div>
          ))}
          {canEditCommandCenter && regions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <select
                value={newZoneRegionId}
                onChange={(e) => setNewZoneRegionId(e.target.value)}
                className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs bg-white"
              >
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <input
                value={newZoneName}
                onChange={(e) => setNewZoneName(e.target.value)}
                placeholder="Add district/division"
                className="flex-1 min-w-[140px] rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleAddZone()}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                + Division
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            {statusMsg}
          </p>
        )}
      </div>

      <BackupRestorePanel />
    </div>
  );
}
