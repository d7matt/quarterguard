import { supabase } from "./supabase";

export type Role = "DIRECTOR" | "REGIONAL_MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "CLIENT";

export interface Membership {
  companyId: string;
  role: Role;
  regionId: string | null;
  clientId: string | null;
}

export interface AuthContext {
  userId: string;
  email: string;
  membership: Membership | null;
  regions: { id: string; name: string }[];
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
    .select("company_id, role, region_id, client_id")
    .eq("user_id", data.user.id)
    .single();
  const membership: Membership | null = m
    ? { companyId: m.company_id, role: m.role as Role, regionId: m.region_id, clientId: m.client_id }
    : null;
  const { data: regs } = await supabase.from("regions").select("id, name");
  current = { userId: data.user.id, email: data.user.email ?? email, membership, regions: (regs ?? []).map((r: any) => ({ id: r.id, name: r.name })) };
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
