import { supabase } from "./supabase";

export type Role = "DIRECTOR" | "REGIONAL_MANAGER" | "MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "GUARD" | "CLIENT" | "ARMOURY" | "OPS_MANAGER";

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

export function getAuthContext(): AuthContext | null {
  return current;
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
  if (supabase) await supabase.auth.signOut();
  current = null;
}

export function regionName(id: string | null): string {
  if (!id) return "All Regions";
  const ctx = current;
  return ctx?.regions.find((r) => r.id === id)?.name ?? id;
}

export function zoneName(id: string | null): string {
  if (!id) return "All Zones";
  const ctx = current;
  return ctx?.zones.find((z) => z.id === id)?.name ?? id;
}
