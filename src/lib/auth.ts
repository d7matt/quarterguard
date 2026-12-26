import { supabase } from "./supabase";

export type Role = "DIRECTOR" | "REGIONAL_MANAGER" | "MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "ARMOURY" | "OPS_MANAGER" | "GUARD" | "CLIENT";

export interface Membership {
  companyId: string;
  role: Role;
  regionId: string | null;
  zoneId: string | null;
  clientId: string | null;
  canPatrol?: boolean;
}

export interface AuthContext {
  userId: string;
  email: string;
  membership: Membership | null;
  regions: { id: string; name: string }[];
  zones: { id: string; regionId: string; name: string }[];
}

let current: AuthContext | null = null;

const LOCAL_ROLE_KEY = "zamu_local_role";
const LOCAL_REGION_KEY = "zamu_local_region";
const LOCAL_ZONE_KEY = "zamu_local_zone";

export function getAuthContext(): AuthContext | null {
  if (current) return current;
  if (typeof localStorage === "undefined") return null;
  const localRole = localStorage.getItem(LOCAL_ROLE_KEY) as Role | null;
  if (localRole) {
    return {
      userId: "local-user",
      email: `${localRole.toLowerCase()}@local.demo`,
      membership: {
        companyId: "comp-demo",
        role: localRole,
        regionId: localStorage.getItem(LOCAL_REGION_KEY) || null,
        zoneId: localStorage.getItem(LOCAL_ZONE_KEY) || null,
        clientId: null,
      },
      regions: [
        { id: "reg-kampala", name: "Kampala Central" },
        { id: "reg-ent", name: "Entebbe / Wakiso" },
      ],
      zones: [
        { id: "zn-ntinda", regionId: "reg-kampala", name: "Ntinda / Nakawa" },
        { id: "zn-kololo", regionId: "reg-kampala", name: "Kololo / Nakasero" },
        { id: "zn-namanve", regionId: "reg-ent", name: "Namanve Industrial" },
      ],
    };
  }
  return null;
}

export function setLocalRole(role: Role, regionId?: string | null, zoneId?: string | null) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(LOCAL_ROLE_KEY, role);
  if (regionId) localStorage.setItem(LOCAL_REGION_KEY, regionId);
  else localStorage.removeItem(LOCAL_REGION_KEY);
  if (zoneId) localStorage.setItem(LOCAL_ZONE_KEY, zoneId);
  else localStorage.removeItem(LOCAL_ZONE_KEY);
  current = null; // reset cache
}

export function clearLocalRole() {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(LOCAL_ROLE_KEY);
  localStorage.removeItem(LOCAL_REGION_KEY);
  localStorage.removeItem(LOCAL_ZONE_KEY);
  current = null;
}

export async function signIn(email: string, password: string): Promise<AuthContext> {
  if (!supabase) throw new Error("Cloud not configured (offline mode)");
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw error ?? new Error("Sign in failed");
  const { data: m } = await supabase
    .from("user_memberships")
    .select("company_id, role, region_id, zone_id, client_id, can_patrol")
    .eq("user_id", data.user.id)
    .single();
  const membership: Membership | null = m
    ? {
        companyId: m.company_id,
        role: m.role as Role,
        regionId: m.region_id,
        zoneId: m.zone_id,
        clientId: m.client_id,
        canPatrol: m.can_patrol,
      }
    : null;
  const { data: regs } = await supabase.from("regions").select("id, name");
  const { data: zns } = await supabase.from("zones").select("id, region_id, name");
  current = {
    userId: data.user.id,
    email: data.user.email ?? email,
    membership,
    regions: (regs ?? []).map((r: any) => ({ id: r.id, name: r.name })),
    zones: (zns ?? []).map((z: any) => ({ id: z.id, regionId: z.region_id, name: z.name })),
  };
  return current;
}

export async function signOut(): Promise<void> {
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {}
  }
  clearLocalRole();
  current = null;
}

export function regionName(id: string | null): string {
  if (!id) return "All Regions";
  const ctx = getAuthContext();
  return ctx?.regions.find((r) => r.id === id)?.name ?? id;
}

export function zoneName(id: string | null): string {
  if (!id) return "All Zones";
  const ctx = getAuthContext();
  return ctx?.zones.find((z) => z.id === id)?.name ?? id;
}
