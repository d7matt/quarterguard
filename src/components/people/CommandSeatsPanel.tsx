import { useEffect, useMemo, useState } from "react";
import { getAuthContext, type Role } from "../../lib/auth";
import {
  canManageCommandSeat,
  canRevokeCommandSeat,
  getAssignableRoles,
  handoverCommandSeat,
  revokeCommandSeat,
  roleLabel,
  type CommandSeatMember,
} from "../../lib/commandSeats";
import { supabase } from "../../lib/supabase";
import { getDatabase } from "../../storage/db";
import type { Region, Zone } from "../../types/domain";

const DEMO_MEMBERS: CommandSeatMember[] = [
  {
    userId: "usr-rm-kampala",
    fullName: "Grace Namukasa",
    email: "grace.namukasa@demo",
    phone: "+256701000222",
    role: "REGIONAL_MANAGER",
    regionId: "reg-kampala",
    zoneId: null,
    isActive: true,
  },
  {
    userId: "usr-mgr-ntinda",
    fullName: "David Okello",
    email: "david.okello@demo",
    phone: "+256701000111",
    role: "MANAGER",
    regionId: "reg-kampala",
    zoneId: "zn-ntinda",
    isActive: true,
  },
  {
    userId: "usr-sup-ntinda",
    fullName: "Samuel Kato",
    email: "samuel.kato@demo",
    phone: "+256702333444",
    role: "SUPERVISOR",
    regionId: "reg-kampala",
    zoneId: "zn-ntinda",
    isActive: true,
  },
  {
    userId: "usr-do-kololo",
    fullName: "Amina Hassan",
    email: "amina.hassan@demo",
    phone: "+256703555666",
    role: "DUTY_OFFICER",
    regionId: "reg-kampala",
    zoneId: "zn-kololo",
    isActive: true,
  },
];

export function CommandSeatsPanel() {
  const auth = getAuthContext();
  const callerRole: Role = auth?.membership?.role ?? "SUPERVISOR";
  const callerRegionId = auth?.membership?.regionId ?? null;
  const callerZoneId = auth?.membership?.zoneId ?? null;
  const callerCompanyId = auth?.membership?.companyId ?? "";
  const isCloud = Boolean(auth?.isSupabaseAuthenticated && supabase);

  const [regions, setRegions] = useState<Region[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [members, setMembers] = useState<CommandSeatMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [createAccountModalOpen, setCreateAccountModalOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  
  // Create account fields
  const [createFullName, setCreateFullName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createRole, setCreateRole] = useState<Role>("GUARD");
  const [createRegionId, setCreateRegionId] = useState(callerRegionId ?? "");
  const [createZoneId, setCreateZoneId] = useState(callerZoneId ?? "");
  const [createGuardId, setCreateGuardId] = useState("");
  const [credentials, setCredentials] = useState<{ email: string; pass: string; role: string } | null>(null);
  
  const [targetRole, setTargetRole] = useState<Role>("SUPERVISOR");
  const [targetRegionId, setTargetRegionId] = useState("");
  const [targetZoneId, setTargetZoneId] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const db = await getDatabase();
      const [localRegions, localZones] = await Promise.all([
        db.regions.toArray(),
        db.zones.toArray(),
      ]);

      // Fallback to auth context territory list if Dexie has not been seeded yet.
      const fallbackRegions: Region[] =
        localRegions.length > 0
          ? localRegions
          : (auth?.regions ?? []).map((r) => ({
              id: r.id,
              companyId: callerCompanyId,
              name: r.name,
            }));

      const fallbackZones: Zone[] =
        localZones.length > 0
          ? localZones
          : (auth?.zones ?? []).map((z) => ({
              id: z.id,
              companyId: callerCompanyId,
              regionId: z.regionId,
              name: z.name,
            }));

      setRegions(scopeRegions(fallbackRegions, callerRole, callerRegionId));
      setZones(scopeZones(fallbackZones, callerRole, callerRegionId, callerZoneId));

      if (isCloud && supabase) {
        let query = supabase
          .from("user_memberships")
          .select("user_id, role, region_id, zone_id, is_active, full_name, phone")
          .eq("company_id", callerCompanyId);

        if (callerRole === "REGIONAL_MANAGER" && callerRegionId) {
          query = query.eq("region_id", callerRegionId);
        } else if (callerRole === "MANAGER" && callerZoneId) {
          query = query.eq("zone_id", callerZoneId);
        }

        const { data, error } = await query;
        if (!error && data) {
          setMembers(
            data.map((row: any) => ({
              userId: row.user_id,
              fullName: row.full_name || row.email || row.user_id,
              email: row.email || "",
              phone: row.phone || "",
              role: row.role as Role,
              regionId: row.region_id ?? null,
              zoneId: row.zone_id ?? null,
              isActive: row.is_active !== false,
            })),
          );
        } else {
          setMembers([]);
        }
      } else {
        setMembers(scopeMembers(DEMO_MEMBERS, callerRole, callerRegionId, callerZoneId));
      }
    } finally {
      setLoading(false);
    }
  }

  const selectedMember = useMemo(
    () => members.find((m) => m.userId === selectedUserId) ?? null,
    [members, selectedUserId],
  );

  const visibleZonesForModal = useMemo(
    () => zones.filter((z) => !targetRegionId || z.regionId === targetRegionId),
    [zones, targetRegionId],
  );

  const assignableRoles = useMemo(() => {
    if (!selectedMember) return [];
    return getAssignableRoles(
      callerRole,
      callerRegionId,
      callerZoneId,
      selectedMember.role,
      targetRegionId || callerRegionId || selectedMember.regionId,
      targetZoneId || callerZoneId || selectedMember.zoneId,
    );
  }, [
    callerRole,
    callerRegionId,
    callerZoneId,
    selectedMember,
    targetRegionId,
    targetZoneId,
  ]);

  function openHandoverModal(member?: CommandSeatMember) {
    setBanner(null);
    const initialMember = member ?? members.find((m) => m.isActive) ?? members[0];
    const nextRegion = initialMember?.regionId ?? callerRegionId ?? regions[0]?.id ?? "";
    const nextZone =
      initialMember?.zoneId ??
      callerZoneId ??
      zones.find((z) => z.regionId === nextRegion)?.id ??
      "";
    setSelectedUserId(initialMember?.userId ?? "");
    setTargetRegionId(nextRegion);
    setTargetZoneId(nextZone);
    setContactPhone(initialMember?.phone ?? "");
    setReason("");

    if (initialMember) {
      const options = getAssignableRoles(
        callerRole,
        callerRegionId,
        callerZoneId,
        initialMember.role,
        nextRegion || null,
        nextZone || null,
      );
      setTargetRole(options[0] ?? initialMember.role);
    }
    setModalOpen(true);
  }

  function handleSelectMember(nextUserId: string) {
    setSelectedUserId(nextUserId);
    const m = members.find((item) => item.userId === nextUserId);
    if (!m) return;
    const nextRegion = m.regionId ?? callerRegionId ?? regions[0]?.id ?? "";
    const nextZone =
      m.zoneId ?? callerZoneId ?? zones.find((z) => z.regionId === nextRegion)?.id ?? "";
    setTargetRegionId(nextRegion);
    setTargetZoneId(nextZone);
    setContactPhone(m.phone);
    const options = getAssignableRoles(
      callerRole,
      callerRegionId,
      callerZoneId,
      m.role,
      nextRegion || null,
      nextZone || null,
    );
    if (options.length > 0 && !options.includes(targetRole as any)) {
      setTargetRole(options[0]);
    }
  }

  async function handleConfirmHandover(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedMember) return;

    const effectiveRegionId = targetRegionId || null;
    const effectiveZoneId = targetRole === "REGIONAL_MANAGER" ? null : targetZoneId || null;

    const allowed = canManageCommandSeat(
      callerRole,
      callerRegionId,
      callerZoneId,
      selectedMember.role,
      targetRole,
      effectiveRegionId,
      effectiveZoneId ?? effectiveRegionId,
    );
    if (!allowed) {
      setBanner({
        kind: "error",
        text: "Permission denied: your role cannot assign this seat or territory.",
      });
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      await handoverCommandSeat({
        callerRole,
        callerRegionId,
        callerZoneId,
        callerActor: auth?.email ?? auth?.userId,
        targetUserId: selectedMember.userId,
        targetName: selectedMember.fullName,
        targetCurrentRole: selectedMember.role,
        targetNewRole: targetRole,
        targetRegionId: effectiveRegionId,
        targetZoneId: effectiveZoneId,
        contactPhone: contactPhone.trim(),
        reason: reason.trim() || undefined,
        skipRemoteRpc: !isCloud,
      });

      setMembers((prev) =>
        prev.map((m) =>
          m.userId === selectedMember.userId
            ? {
                ...m,
                role: targetRole,
                regionId: effectiveRegionId,
                zoneId: effectiveZoneId,
                phone: contactPhone.trim(),
              }
            : m,
        ),
      );
      setModalOpen(false);
      await loadData();
      setBanner({
        kind: "success",
        text: "Seat handed over & territory CC alert number updated automatically",
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not complete seat handover.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const { error } = await supabase.functions.invoke('create-company-user', {
        body: {
          email: createEmail,
          password: createPassword,
          fullName: createFullName,
          phone: createPhone,
          role: createRole,
          regionId: createRegionId,
          zoneId: createZoneId,
          guardId: createGuardId || null,
          canPatrol: true
        }
      });
      if (error) throw new Error(error.message);
      
      setCredentials({ email: createEmail, pass: createPassword, role: createRole });
      setCreateAccountModalOpen(false);
      await loadData();
      setBanner({ kind: "success", text: "Account created successfully." });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not create account.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeSeat(member: CommandSeatMember) {
    if (!canRevokeCommandSeat(callerRole, callerRegionId, member.role, member.regionId)) {
      setBanner({
        kind: "error",
        text: "Permission denied: only Directors and Regional Managers can revoke seats.",
      });
      return;
    }

    setBanner(null);
    try {
      await revokeCommandSeat({
        callerRole,
        callerRegionId,
        callerActor: auth?.email ?? auth?.userId,
        targetUserId: member.userId,
        targetName: member.fullName,
        targetCurrentRole: member.role,
        targetRegionId: member.regionId,
        targetZoneId: member.zoneId,
        skipRemoteRpc: !isCloud,
      });

      setMembers((prev) =>
        prev.map((m) => (m.userId === member.userId ? { ...m, isActive: false } : m)),
      );
      setBanner({
        kind: "success",
        text: `${member.fullName}'s command seat has been revoked.`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not revoke command seat.",
      });
    }
  }

  const findRegionName = (id: string | null) =>
    regions.find((r) => r.id === id)?.name ?? (id || "All Regions");
  const findZoneName = (id: string | null) =>
    zones.find((z) => z.id === id)?.name ?? (id || "All Divisions");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-950">Command Seats &amp; Roles</h2>
          <p className="text-xs text-slate-500">
            Active territory seats, CC alert phones, promotions, and offboarding.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openHandoverModal()}
          className="px-4 py-2 rounded-xl bg-slate-100 text-slate-800 text-sm font-semibold min-h-[44px] hover:bg-slate-200"
        >
          Promote / Hand Over Seat
        </button>
        {isCloud && (callerRole === 'DIRECTOR' || callerRole === 'REGIONAL_MANAGER') && (
          <button
            type="button"
            onClick={() => setCreateAccountModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold min-h-[44px] hover:bg-emerald-700"
          >
            + Create Staff / Client Account
          </button>
        )}
      </div>

      {banner && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.kind === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 py-6">Loading command seats...</div>
      ) : (
        <>
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Active Territory Seats (CC Alert Routing)
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              {regions.map((reg) => {
                const regZones = zones.filter((z) => z.regionId === reg.id);
                return (
                  <div
                    key={reg.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase text-slate-600">Region</p>
                        <h4 className="font-bold text-navy-950">{reg.name}</h4>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-navy-900 text-white text-[10px] font-bold uppercase">
                        Regional Mgr
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 bg-slate-50 rounded-xl p-3">
                      <p className="font-semibold">
                        {reg.regionalManagerName || "Unassigned"}
                      </p>
                      <p className="text-slate-500">
                        CC Phone: {reg.regionalManagerPhone || "Not set"}
                      </p>
                    </div>

                    {regZones.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <p className="text-[11px] font-bold uppercase text-slate-600">
                          Divisions / Districts
                        </p>
                        {regZones.map((zone) => (
                          <div
                            key={zone.id}
                            className="flex items-center justify-between gap-2 border border-slate-100 rounded-xl px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-navy-950">{zone.name}</p>
                              <p className="text-slate-500">
                                {zone.managerName || "Unassigned"}
                              </p>
                            </div>
                            <span className="font-mono text-slate-700">
                              {zone.managerPhone || "No CC phone"}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Staff Command Accounts
            </h3>
            <div className="grid gap-3">
              {members.length === 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm text-slate-500">
                  No command accounts found in your territory scope.
                </div>
              )}
              {members.map((member) => {
                const canRevoke = canRevokeCommandSeat(
                  callerRole,
                  callerRegionId,
                  member.role,
                  member.regionId,
                );
                return (
                  <div
                    key={member.userId}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-navy-950">{member.fullName}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold uppercase">
                          {roleLabel(member.role)}
                        </span>
                        {!member.isActive && (
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold uppercase">
                            Revoked
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {findRegionName(member.regionId)}
                        {member.zoneId ? ` • ${findZoneName(member.zoneId)}` : ""}
                        {member.phone ? ` • ${member.phone}` : ""}
                      </p>
                      {member.email && (
                        <p className="text-[11px] text-slate-600">{member.email}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openHandoverModal(member)}
                        className="px-3 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold min-h-[44px] hover:bg-slate-200"
                      >
                        Hand Over Seat
                      </button>
                      {canRevoke && member.isActive && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeSeat(member)}
                          className="px-3 py-2 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold min-h-[44px] hover:bg-red-100"
                        >
                          Revoke Seat / Offboard
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {createAccountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAccount}
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-navy-950">Create Staff / Client Account</h3>
                <p className="text-xs text-slate-500">
                  Provision new user login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateAccountModalOpen(false)}
                className="text-slate-600 hover:text-slate-700 text-sm font-bold px-2 py-1"
              >
                Close
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                <input type="text" value={createFullName} onChange={(e) => setCreateFullName(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2" required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
                <input type="email" value={createEmail} onChange={(e) => setCreateEmail(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2" required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
                <div className="flex gap-2">
                  <input type="text" value={createPassword} onChange={(e) => setCreatePassword(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2" required minLength={8} />
                  <button type="button" onClick={() => setCreatePassword(Math.random().toString(36).slice(-8))} className="px-3 bg-slate-100 rounded-xl">Gen</button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
                <input type="tel" value={createPhone} onChange={(e) => setCreatePhone(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2" placeholder="+256..." />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Role</label>
                <select value={createRole} onChange={(e) => setCreateRole(e.target.value as Role)} className="w-full border border-slate-300 rounded-xl px-3 py-2">
                  {(callerRole === 'DIRECTOR' ? ["REGIONAL_MANAGER", "MANAGER", "SUPERVISOR", "DUTY_OFFICER", "GUARD", "CLIENT"] : ["MANAGER", "SUPERVISOR", "DUTY_OFFICER", "GUARD", "CLIENT"]).map(r => <option key={r} value={r}>{roleLabel(r as Role)}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Region</label>
                <select value={createRegionId} onChange={(e) => { setCreateRegionId(e.target.value); setCreateZoneId(""); }} disabled={callerRole === 'REGIONAL_MANAGER'} className="w-full border border-slate-300 rounded-xl px-3 py-2 disabled:bg-slate-100">
                  {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
              {createRole !== 'REGIONAL_MANAGER' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Division</label>
                  <select value={createZoneId} onChange={(e) => setCreateZoneId(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2">
                    {zones.filter(z => z.regionId === createRegionId).map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                  </select>
                </div>
              )}
              {createRole === 'GUARD' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Link to Guard (Optional)</label>
                  <input type="text" value={createGuardId} onChange={(e) => setCreateGuardId(e.target.value)} className="w-full border border-slate-300 rounded-xl px-3 py-2" placeholder="Guard ID" />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateAccountModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold">Cancel</button>
              <button type="submit" disabled={submitting} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold">{submitting ? "Creating..." : "Create Account"}</button>
            </div>
          </form>
        </div>
      )}

      {credentials && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm p-5 space-y-4">
            <h3 className="text-base font-bold text-navy-950">Credentials Created</h3>
            <div className="bg-slate-50 p-3 rounded-xl text-sm font-mono space-y-1">
              <p>Email: {credentials.email}</p>
              <p>Pass: {credentials.pass}</p>
              <p>Role: {roleLabel(credentials.role as Role)}</p>
              <p>URL: https://vercel.app</p>
            </div>
            <button onClick={() => { navigator.clipboard.writeText(`Email: ${credentials.email}\nPass: ${credentials.pass}\nRole: ${roleLabel(credentials.role as Role)}\nURL: https://vercel.app`); setCredentials(null); }} className="w-full px-4 py-2 bg-emerald-600 text-white rounded-xl">Copy to Clipboard</button>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmHandover}
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-navy-950">Promote / Hand Over Seat</h3>
                <p className="text-xs text-slate-500">
                  Options are filtered strictly by your command permissions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-600 hover:text-slate-700 text-sm font-bold px-2 py-1"
              >
                Close
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Staff Member
                </label>
                <select
                  value={selectedUserId}
                  onChange={(e) => handleSelectMember(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px] bg-white"
                  required
                >
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} ({roleLabel(m.role)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Region
                </label>
                <select
                  value={targetRegionId}
                  onChange={(e) => {
                    const nextReg = e.target.value;
                    setTargetRegionId(nextReg);
                    const firstZone = zones.find((z) => z.regionId === nextReg);
                    setTargetZoneId(firstZone?.id ?? "");
                  }}
                  disabled={callerRole !== "DIRECTOR"}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px] bg-white disabled:bg-slate-100"
                >
                  {regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Target Role
                </label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as Role)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px] bg-white"
                  required
                >
                  {assignableRoles.length === 0 ? (
                    <option value="">No permitted roles for this seat</option>
                  ) : (
                    assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {roleLabel(r)}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {targetRole !== "REGIONAL_MANAGER" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Division / District
                  </label>
                  <select
                    value={targetZoneId}
                    onChange={(e) => setTargetZoneId(e.target.value)}
                    disabled={callerRole === "MANAGER"}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px] bg-white disabled:bg-slate-100"
                    required
                  >
                    {visibleZonesForModal.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Contact Phone (Territory CC Alert Number)
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+256701000111"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Handover Note (Optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Acting Division Manager takeover"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 min-h-[44px]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-semibold min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || assignableRoles.length === 0}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold min-h-[44px] disabled:opacity-50"
              >
                {submitting ? "Updating..." : "Confirm Promotion & Handover"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function scopeRegions(regions: Region[], role: Role, regionId: string | null): Region[] {
  if (role === "DIRECTOR" || !regionId) return regions;
  return regions.filter((r) => r.id === regionId);
}

function scopeZones(
  zones: Zone[],
  role: Role,
  regionId: string | null,
  zoneId: string | null,
): Zone[] {
  if (role === "DIRECTOR") return zones;
  if (role === "REGIONAL_MANAGER" && regionId) {
    return zones.filter((z) => z.regionId === regionId);
  }
  if (role === "MANAGER" && zoneId) {
    return zones.filter((z) => z.id === zoneId);
  }
  return zones;
}

function scopeMembers(
  members: CommandSeatMember[],
  role: Role,
  regionId: string | null,
  zoneId: string | null,
): CommandSeatMember[] {
  if (role === "DIRECTOR") return members;
  if (role === "REGIONAL_MANAGER" && regionId) {
    return members.filter((m) => m.regionId === regionId);
  }
  if (role === "MANAGER" && zoneId) {
    return members.filter((m) => m.zoneId === zoneId);
  }
  return [];
}
