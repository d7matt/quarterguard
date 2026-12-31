import { supabase } from "./supabase";
import type { Guard } from "../types/domain";
import { hashGuardPin, verifyPinHash } from "./pin";
import { initDatabase, wipeLocalCompanyData } from "../storage/db";
import { countUnsyncedRecords, pushUnsyncedOnly, isOnline } from "../storage/cloudSync";

export type Role = "DIRECTOR" | "REGIONAL_MANAGER" | "MANAGER" | "SUPERVISOR" | "DUTY_OFFICER" | "ARMOURY" | "OPS_MANAGER" | "GUARD" | "CLIENT";

export interface Membership {
  companyId: string;
  role: Role;
  regionId: string | null;
  zoneId: string | null;
  clientId: string | null;
  canPatrol?: boolean;
  isPlatformAdmin?: boolean;
}

export interface AuthContext {
  userId: string;
  email: string;
  membership: Membership | null;
  regions: { id: string; name: string }[];
  zones: { id: string; regionId: string; name: string }[];
  isSupabaseAuthenticated: boolean;
  isPlatformAdmin?: boolean;
}

let current: AuthContext | null = null;

// Screens that need to hear about sign-in and sign-out.
const listeners = new Set<(auth: AuthContext | null) => void>();
const LOCAL_CLOUD_AUTH_USER = "zamu_cloud_auth_user";

const LOCAL_DEMO_ACTIVATED = "zamu_demo_activated";

const LOCAL_ROLE_KEY = "zamu_local_role";
const LOCAL_REGION_KEY = "zamu_local_region";
const LOCAL_ZONE_KEY = "zamu_zone_key";
const LOCAL_CLOUD_AUTH_KEY = "zamu_cloud_auth";
const LOCAL_CLOUD_AUTH_ROLE = "zamu_cloud_auth_role";
const LOCAL_CLOUD_AUTH_COMPANY = "zamu_cloud_auth_company";
const LOCAL_CLOUD_AUTH_CLIENT = "zamu_cloud_auth_client";
const LOCAL_CLOUD_AUTH_REGION = "zamu_cloud_auth_region";
const LOCAL_CLOUD_AUTH_ZONE = "zamu_cloud_auth_zone";
const LOCAL_CLOUD_AUTH_REGIONS = "zamu_cloud_auth_regions";
const LOCAL_CLOUD_AUTH_ZONES = "zamu_cloud_auth_zones";
const LOCAL_CLOUD_AUTH_EMAIL = "zamu_cloud_auth_email";
const LOCAL_CLOUD_AUTH_PLATFORM_ADMIN = "zamu_cloud_auth_platform_admin";

const VALID_ROLES: Role[] = [
  "DIRECTOR", "REGIONAL_MANAGER", "MANAGER", "SUPERVISOR", "DUTY_OFFICER", "ARMOURY", "OPS_MANAGER", "GUARD", "CLIENT",
];

export function getAuthContext(): AuthContext | null {
  if (current) return current;
  if (typeof localStorage === "undefined") return null;
  const cloudAuth = localStorage.getItem(LOCAL_CLOUD_AUTH_KEY) === "1";
  if (cloudAuth) {
    const storedRole = localStorage.getItem(LOCAL_CLOUD_AUTH_ROLE) ?? "";
    if (!VALID_ROLES.includes(storedRole as Role)) {
      clearCloudAuthContext();
      return null;
    }
    // Never trust zamu_cloud_auth_platform_admin blindly from localStorage.
    // Privilege flags stay false until verified against public.user_memberships on the server.
    return {
      userId: localStorage.getItem(LOCAL_CLOUD_AUTH_USER) ?? "cloud-user",
      email: localStorage.getItem(LOCAL_CLOUD_AUTH_EMAIL) ?? "cloud-user@demo",
      membership: {
        companyId: localStorage.getItem(LOCAL_CLOUD_AUTH_COMPANY) ?? "",
        role: storedRole as Role,
        regionId: localStorage.getItem(LOCAL_CLOUD_AUTH_REGION) || null,
        zoneId: localStorage.getItem(LOCAL_CLOUD_AUTH_ZONE) || null,
        clientId: localStorage.getItem(LOCAL_CLOUD_AUTH_CLIENT) || null,
        isPlatformAdmin: false,
      },
      regions: (() => {
        try {
          const saved = localStorage.getItem(LOCAL_CLOUD_AUTH_REGIONS);
          if (saved) return JSON.parse(saved) as { id: string; name: string }[];
        } catch {
          // ignore malformed cache
        }
        return [];
      })(),
      zones: (() => {
        try {
          const saved = localStorage.getItem(LOCAL_CLOUD_AUTH_ZONES);
          if (saved) return JSON.parse(saved) as { id: string; regionId: string; name: string }[];
        } catch {
          // ignore malformed cache
        }
        return [];
      })(),
      isSupabaseAuthenticated: true,
      isPlatformAdmin: false,
    };
  }
  const localRole = localStorage.getItem(LOCAL_ROLE_KEY) as Role | null;
  const demoActivated = localStorage.getItem(LOCAL_DEMO_ACTIVATED) === "1";
  if (localRole || demoActivated) {
    return {
      userId: "local-user",
      email: `${localRole?.toLowerCase() ?? "guest"}@local.demo`,
      membership: localRole ? {
        companyId: "comp-demo",
        role: localRole,
        regionId: localStorage.getItem(LOCAL_REGION_KEY) || null,
        zoneId: localStorage.getItem(LOCAL_ZONE_KEY) || null,
        clientId: null,
      } : null,
      regions: [
        { id: "reg-kampala", name: "Kampala Central" },
        { id: "reg-ent", name: "Entebbe / Wakiso" },
      ],
      zones: [
        { id: "zn-ntinda", regionId: "reg-kampala", name: "Ntinda / Nakawa" },
        { id: "zn-kololo", regionId: "reg-kampala", name: "Kololo / Nakasero" },
        { id: "zn-namanve", regionId: "reg-ent", name: "Namanve Industrial" },
      ],
      isSupabaseAuthenticated: false,
    };
  }
  return null;
}

export function setCloudAuthContext(
  role: Role,
  regionId?: string | null,
  zoneId?: string | null,
  companyId?: string | null,
  clientId?: string | null,
  isPlatformAdmin?: boolean,
) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(LOCAL_CLOUD_AUTH_KEY, "1");
  localStorage.setItem(LOCAL_CLOUD_AUTH_ROLE, role);
  if (companyId) localStorage.setItem(LOCAL_CLOUD_AUTH_COMPANY, companyId);
  else localStorage.removeItem(LOCAL_CLOUD_AUTH_COMPANY);
  if (clientId !== undefined) {
    if (clientId) localStorage.setItem(LOCAL_CLOUD_AUTH_CLIENT, clientId);
    else localStorage.removeItem(LOCAL_CLOUD_AUTH_CLIENT);
  }
  if (regionId) localStorage.setItem(LOCAL_CLOUD_AUTH_REGION, regionId);
  else localStorage.removeItem(LOCAL_CLOUD_AUTH_REGION);
  if (zoneId) localStorage.setItem(LOCAL_CLOUD_AUTH_ZONE, zoneId);
  else localStorage.removeItem(LOCAL_CLOUD_AUTH_ZONE);
  if (isPlatformAdmin) localStorage.setItem(LOCAL_CLOUD_AUTH_PLATFORM_ADMIN, "1");
  else localStorage.removeItem(LOCAL_CLOUD_AUTH_PLATFORM_ADMIN);
  current = null;
}

export function clearCloudAuthContext() {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem(LOCAL_CLOUD_AUTH_KEY);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_ROLE);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_EMAIL);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_USER);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_COMPANY);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_CLIENT);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_REGION);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_ZONE);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_REGIONS);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_ZONES);
  localStorage.removeItem(LOCAL_CLOUD_AUTH_PLATFORM_ADMIN);
  current = null;
}

/** Returns true when an active Supabase-backed session is present (not local Demo Sandbox mode). */
export function isSupabaseAuthenticated(): boolean {
  const ctx = getAuthContext();
  return Boolean(ctx?.isSupabaseAuthenticated);
}

/** Returns true when running in unauthenticated local Demo Sandbox mode. */
export function isLocalDemoMode(): boolean {
  const ctx = getAuthContext();
  return Boolean(ctx && !ctx.isSupabaseAuthenticated);
}

export function isDemoSandboxActivated(): boolean {
  return localStorage.getItem(LOCAL_DEMO_ACTIVATED) === "1";
}

export function activateDemoSandbox() {
  localStorage.setItem(LOCAL_DEMO_ACTIVATED, "1");
  current = null;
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
  localStorage.removeItem(LOCAL_DEMO_ACTIVATED);
  current = null;
}

const dppaConsentKey = "zamu_dppa_consent";

export async function signIn(email: string, password: string): Promise<AuthContext> {
  if (!supabase) throw new Error("Cloud not configured (offline mode)");
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw error ?? new Error("Sign in failed");
  const { data: m, error: mError } = await supabase
    .from("user_memberships")
    .select("company_id, role, region_id, zone_id, client_id, can_patrol, is_platform_admin, is_active")
    .eq("user_id", data.user.id)
    .single();
  
  if (mError || !m) throw new Error("No Company Role Assigned");
  if ((m as { is_active?: boolean }).is_active === false) {
    await signOutUser({ isRevocation: true });
    throw new Error("Access Revoked — Contact HQ Admin");
  }

  // H9: Uganda Data Protection & Privacy Act (2019) Notice & Consent
  // Show on first authenticated startup, explaining collection of NIN, NSSF, phone, and shift GPS
  // for employment & security verification. Require explicit consent before proceeding.
  const hasGivenDPPAConsent = typeof localStorage !== "undefined"
    && localStorage.getItem(dppaConsentKey) === "1";
  if (!hasGivenDPPAConsent) {
    // Display consent modal in the auth flow
    if (typeof window !== "undefined") {
      const consentGiven = window.confirm(
        "Uganda Data Protection & Privacy Act (2019) Consent\n\n" +
        "This app collects the following data for employment and security verification:\n" +
        "- National Identification Number (NIN)\n" +
        "- NSSF Number (5% statutory contribution)\n" +
        "- Registered Phone Number\n" +
        "- Shift GPS location data (check-in/check-out)\n\n" +
        "This data is stored securely and used only for:\n" +
        "• Employment verification and guard roster management\n" +
        "• Security incident investigation\n" +
        "• Regulatory compliance reporting\n\n" +
        "Do you consent to this data collection?"
      );
      if (!consentGiven) {
        await signOutUser({ isRevocation: true });
        throw new Error("DPPA consent required to use this app.");
      }
      // Store consent once user agrees
      try {
        localStorage.setItem(dppaConsentKey, "1");
      } catch {}
    }
  }

  const isAdmin = Boolean(m.is_platform_admin);

  const membership: Membership = {
    companyId: m.company_id,
    role: m.role as Role,
    regionId: m.region_id,
    zoneId: m.zone_id,
    clientId: m.client_id,
    canPatrol: m.can_patrol,
    isPlatformAdmin: isAdmin,
  };
  const { data: regs } = await supabase.from("regions").select("id, name");
  const { data: zns } = await supabase.from("zones").select("id, region_id, name");
  const context: AuthContext = {
    userId: data.user.id,
    email: data.user.email ?? email,
    membership,
    regions: (regs ?? []).map((r: any) => ({ id: r.id, name: r.name })),
    zones: (zns ?? []).map((z: any) => ({ id: z.id, regionId: z.region_id, name: z.name })),
    isSupabaseAuthenticated: true,
    isPlatformAdmin: isAdmin,
  };
  const previousCompanyId =
    typeof localStorage !== "undefined" ? localStorage.getItem(LOCAL_CLOUD_AUTH_COMPANY) : null;
  if (previousCompanyId && previousCompanyId !== membership.companyId) {
    try {
      await wipeLocalCompanyData();
    } catch {}
  }
  // Persist minimal cloud auth state so the session survives page reloads and the demo switcher stays locked down.
  // Store the REAL companyId from the Supabase membership (never 'comp-demo' in an authenticated session).
  setCloudAuthContext(
    membership.role,
    membership.regionId ?? null,
    membership.zoneId ?? null,
    membership.companyId,
    membership.clientId ?? null,
    isAdmin,
  );
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(LOCAL_CLOUD_AUTH_EMAIL, email);
    localStorage.setItem(LOCAL_CLOUD_AUTH_USER, data.user.id);
  }
  // setCloudAuthContext() clears the cache, so set it again and tell the app.
  current = context;
  listeners.forEach((notify) => notify(context));
  return context;
}

export async function signOutUser(opts?: {
  skipFlush?: boolean;
  isRevocation?: boolean;
}): Promise<{ ok: boolean; unsentCount?: number }> {
  if (opts?.isRevocation) {
    // Revocation path: wipe everything and sign out immediately.
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {}
    }
    try {
      await wipeLocalCompanyData();
    } catch {}
    clearLocalRole();
    clearCloudAuthContext();
    current = null;
    listeners.forEach((notify) => notify(null));
    return { ok: true, unsentCount: 0 };
  }

  // === Fast Pre-Logout Check (ONE step at a time, using ; instead of &&) ===
  const ctx = getAuthContext();
  const companyId = ctx?.membership?.companyId;
  // Count only real unsent records, excluding demo/seed IDs.
  const unsentRealCount = await countUnsyncedRecords(companyId); // < 10ms local IndexedDB count

  if (unsentRealCount === 0) {
    // No unsent records: immediately clear state and sign out fire-and-forget.
    if (supabase) {
      // signOut fire-and-forget with 2-second timeout.
      const signOutTimeout = new Promise<void>((_, reject) => {
        setTimeout(() => reject(new Error("supabase.signOut timeout")), 2000);
      });
      void Promise.race([supabase.auth.signOut(), signOutTimeout]).catch(() => {/* best-effort */});
    }
    // Clear local session keys immediately (before network I/O).
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("zamu_cloud_auth_user");
      localStorage.removeItem("zamu_cloud_auth");
      localStorage.removeItem("zamu_cloud_auth_role");
      localStorage.removeItem("zamu_cloud_auth_company");
      localStorage.removeItem("zamu_cloud_auth_client");
      localStorage.removeItem("zamu_cloud_auth_region");
      localStorage.removeItem("zamu_cloud_auth_zone");
      localStorage.removeItem("zamu_cloud_auth_regions");
      localStorage.removeItem("zamu_cloud_auth_zones");
      localStorage.removeItem("zamu_cloud_auth_email");
      localStorage.removeItem("zamu_cloud_auth_platform_admin");
    }
    // DO NOT call wipeLocalCompanyData when there are no unsent records and user chooses pure sign-out.
    // Only wipe on revocation path.
    clearLocalRole();
    clearCloudAuthContext();
    current = null;
    listeners.forEach((notify) => notify(null));
    // Update React auth state to null synchronously (will be picked up by subscribers).
    // This runs < 50ms because it's pure localStorage/Dexie ops with no network.
    return { ok: true, unsentCount: 0 };
  }

  // Unsent records exist (> 0 real unsent): show 3-choice in-app modal dialog.
  // Replace browser window.confirm() / window.alert() with clean in-app modal.
  if (typeof window !== "undefined") {
    const result = await new Promise<{ action: string }>((resolve) => {
      const modal = document.createElement("div");
      modal.innerHTML = `
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full border border-slate-200 shadow-xl text-center">
            <h3 className="text-xl font-bold text-navy-950 mb-4">Unsent Records Detected</h3>
            <p className="text-slate-600 mb-6">You have ${unsentRealCount} unsent record(s) on this phone.</p>
            <p className="text-slate-600 mb-4">Choose an action below.</p>
            <div className="space-y-3">
              <button id="sync-signout" className="w-full py-3 bg-navy-900 text-white rounded-2xl font-semibold hover:bg-navy-950 transition">1. Sync & Sign Out</button>
              <button id="export-signout" className="w-full py-3 bg-emerald-700 text-white rounded-2xl font-semibold hover:bg-emerald-600 transition">2. Export Full Backup JSON then Sign Out</button>
              <button id="keep-working" className="w-full py-3 bg-slate-200 text-slate-800 rounded-2xl font-semibold hover:bg-slate-100 transition">3. Keep Working (Dismiss)</button>
            </div>
          </div>
        </div>
      `;
      document.body.insertAdjacentHTML("beforeend", modal.innerHTML);

      const syncBtn = document.getElementById("sync-signout") as HTMLButtonElement;
      const exportBtn = document.getElementById("export-signout") as HTMLButtonElement;
      const keepBtn = document.getElementById("keep-working") as HTMLButtonElement;

      syncBtn.onclick = () => {
        document.body.removeChild(modal.firstElementChild!);
        resolve({ action: "sync-and-signout" });
      };
      exportBtn.onclick = () => {
        document.body.removeChild(modal.firstElementChild!);
        resolve({ action: "export-and-signout" });
      };
      keepBtn.onclick = () => {
        document.body.removeChild(modal.firstElementChild!);
        resolve({ action: "keep-working" });
      };
    });

    if (result.action === "sync-and-signout") {
      if (isOnline()) {
        try {
          await Promise.race([
            pushUnsyncedOnly(),
            new Promise((_, rej) => setTimeout(() => rej(new Error("push timeout")), 3000)),
          ]);
        } catch {}
      }
      const postSyncUnsents = await countUnsyncedRecords(companyId);
      if (postSyncUnsents > 0) {
        return { ok: true, unsentCount: postSyncUnsents };
      }
      if (supabase) {
        const signOutTimeout = new Promise<void>((_, reject) => {
          setTimeout(() => reject(new Error("supabase.signOut timeout")), 2000);
        });
        void Promise.race([supabase.auth.signOut(), signOutTimeout]).catch(() => {/* best-effort */});
      }
      try {
        await wipeLocalCompanyData(companyId);
      } catch {}
      clearLocalRole();
      clearCloudAuthContext();
      current = null;
      listeners.forEach((notify) => notify(null));
      return { ok: true, unsentCount: 0 };
    } else if (result.action === "export-and-signout") {
      if (typeof localStorage !== "undefined") {
        try {
          const db = await initDatabase();
          const unsyncedPatrols = await db.logs.filter((l) => !l.syncedAtUtc).toArray();
          const unsyncedIncidents = await db.incidents.filter((i) => !i.syncedAtUtc).toArray();
          const unsyncedVisitors = await db.visitorLogs.filter((v) => !v.syncedAtUtc).toArray();
          const unsyncedArmoury = await db.armouryLogs.filter((a) => !a.syncedAtUtc).toArray();
          const unsyncedOB = await db.occurrenceBookEntries.filter((e) => !e.syncedAtUtc).toArray();
          const unsyncedWelfare = await db.meta.filter((r) => r.key.startsWith("welfare-out:")).toArray();

          const backupData = {
            timestamp: new Date().toISOString(),
            unsyncedPatrols,
            unsyncedIncidents,
            unsyncedVisitors,
            unsyncedArmoury,
            unsyncedOB,
            unsyncedWelfare,
          };
          const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `askaripulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
        } catch {}
      }
      if (supabase) {
        const signOutTimeout = new Promise<void>((_, reject) => {
          setTimeout(() => reject(new Error("supabase.signOut timeout")), 2000);
        });
        void Promise.race([supabase.auth.signOut(), signOutTimeout]).catch(() => {/* best-effort */});
      }
      try {
        await wipeLocalCompanyData(companyId);
      } catch {}
      clearLocalRole();
      clearCloudAuthContext();
      current = null;
      listeners.forEach((notify) => notify(null));
      return { ok: true, unsentCount: 0 };
    } else {
      return { ok: true, unsentCount: unsentRealCount };
    }
  }

  // Fallback if window is undefined (e.g., server-side rendering).
  if (supabase) {
    const signOutTimeout = new Promise<void>((_, reject) => {
      setTimeout(() => reject(new Error("supabase.signOut timeout")), 2000);
    });
    void Promise.race([supabase.auth.signOut(), signOutTimeout]).catch(() => {/* best-effort */});
  }
  try {
    await wipeLocalCompanyData(companyId);
  } catch {}
  clearLocalRole();
  clearCloudAuthContext();
  current = null;
  listeners.forEach((notify) => notify(null));
  return { ok: true, unsentCount: 0 };
}

/** Send a password reset email via Supabase Auth. */
export async function requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes("@")) {
    return { ok: false, message: "Enter your email address first." };
  }
  if (!supabase) {
    return { ok: false, message: "Cloud auth is not configured on this device." };
  }
  const { error } = await supabase.auth.resetPasswordForEmail(trimmed);
  if (error) {
    return { ok: false, message: error.message || "Could not send password reset email." };
  }
  return { ok: true, message: `Password reset link sent to ${trimmed}. Check your inbox.` };
}

async function cacheLocalGuardPinVerifier(guardId: string, pin: string): Promise<void> {
  try {
    const { pinSalt, pinHash } = await hashGuardPin(pin);
    const db = await initDatabase();
    const existing = await db.guards.get(guardId);
    if (existing) {
      await db.guards.update(guardId, { pinSalt, pinHash });
    }
  } catch {
    // Best-effort offline verifier cache; online verification already succeeded.
  }
}

/**
 * Verify a guard's 4-digit PIN online via `supabase.rpc('verify_guard_pin')`
 * or fall back to a per-device cached local PBKDF2-SHA256 verifier when offline
 * (or in local demo mode / unsynced newly-created local guard).
 * When online verification succeeds, refreshes the local PBKDF2-SHA256 verifier
 * in Dexie without ever downloading secrets from the server.
 */
export async function verifyGuardPinOnlineOrLocal(guard: Guard, pin: string): Promise<boolean> {
  if (!pin || pin.length !== 4 || !/^\d{4}$/.test(pin)) return false;
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  let localSalt = guard.pinSalt ?? "";
  let localHash = guard.pinHash ?? "";
  let hasLocalHash = Boolean(localSalt && localHash);
  const isUnsyncedLocalGuard = !guard.syncedAtUtc;

  if (online && supabase && isSupabaseAuthenticated()) {
    try {
      const { data, error } = await supabase.rpc("verify_guard_pin", {
        p_guard_id: guard.id,
        p_pin: pin,
      });
      if (!error && data !== null && data !== undefined) {
        let verified = false;
        if (typeof data === "boolean") {
          verified = data;
        } else if (typeof data === "object") {
          const obj = data as { ok?: boolean; valid?: boolean; verified?: boolean; reason?: string };
          if (obj.ok === true || obj.valid === true || obj.verified === true) verified = true;
          else if (obj.ok === false || obj.valid === false || obj.verified === false) verified = false;
        }
        if (verified) {
          await cacheLocalGuardPinVerifier(guard.id, pin);
        }
        return verified;
      }
      // Never fall back locally if the server explicitly rejects/locks out the attempt.
      const msg = String(error?.message ?? "").toLowerCase();
      if (msg.includes("lock") || msg.includes("too many") || msg.includes("attempt")) {
        return false;
      }
      // On weak 2G/3G signal (any !data && error, including Safari "Load failed" or timeout),
      // fall back to the guard's cached local PBKDF2 verifier in Dexie.
      if (!data && error) {
        if (!hasLocalHash) {
          try {
            const db = await initDatabase();
            const stored = await db.guards.get(guard.id);
            if (stored?.pinSalt && stored?.pinHash) {
              localSalt = stored.pinSalt;
              localHash = stored.pinHash;
              hasLocalHash = true;
            }
          } catch {
            // Ignore Dexie read failure.
          }
        }
        if (hasLocalHash) {
          return verifyPinHash(pin, localSalt, localHash);
        }
      }
      // When online and no local verifier is cached, reject.
      if (!isUnsyncedLocalGuard) return false;
    } catch {
      // Network/RPC failure (including Safari "Load failed" / AbortError): fall back to cached local PBKDF2 verifier.
      if (!hasLocalHash) {
        try {
          const db = await initDatabase();
          const stored = await db.guards.get(guard.id);
          if (stored?.pinSalt && stored?.pinHash) {
            localSalt = stored.pinSalt;
            localHash = stored.pinHash;
            hasLocalHash = true;
          }
        } catch {
          // Ignore Dexie read failure.
        }
      }
      if (hasLocalHash) {
        return verifyPinHash(pin, localSalt, localHash);
      }
      if (!isUnsyncedLocalGuard) return false;
    }
  }

  // If offline and the caller passed a stale guard object, check Dexie for the cached verifier.
  if (!hasLocalHash) {
    try {
      const db = await initDatabase();
      const stored = await db.guards.get(guard.id);
      if (stored?.pinSalt && stored?.pinHash) {
        localSalt = stored.pinSalt;
        localHash = stored.pinHash;
        hasLocalHash = true;
      }
    } catch {
      // Ignore Dexie read failure.
    }
  }

  // Offline / local demo / unsynced locally-created guard fallback (PBKDF2 only).
  if (hasLocalHash && (!online || !isSupabaseAuthenticated() || isUnsyncedLocalGuard)) {
    return verifyPinHash(pin, localSalt, localHash);
  }
  return false;
}

/** Alias kept for backward compatibility with existing callers and tests. */
export const verifyGuardPin = verifyGuardPinOnlineOrLocal;

/**
 * Server-authoritative session restore: verifies active membership in
 * `public.user_memberships` (`is_active = true`) before trusting role or
 * platform-admin flags. Immediately clears stale privilege flags if the
 * session is missing, unverified, or inactive.
 */
const LAST_ONLINE_VERIFIED_KEY = "zamu_last_online_verified_utc";
export const OFFLINE_SESSION_MAX_MS = 72 * 60 * 60 * 1000;

export function isOfflineSessionExpired(nowMs: number = Date.now()): boolean {
  if (typeof localStorage === "undefined") return false;
  const raw = localStorage.getItem(LAST_ONLINE_VERIFIED_KEY);
  if (!raw) return false;
  const lastMs = Date.parse(raw);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs > OFFLINE_SESSION_MAX_MS;
}

export async function verifyAndRestoreSession(): Promise<AuthContext | null> {
  if (!supabase) return getAuthContext();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (isOfflineSessionExpired()) {
      clearCloudAuthContext();
      listeners.forEach((notify) => notify(null));
      return null;
    }
    return getAuthContext();
  }
  try {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (sessionErr || !user) {
      if (typeof localStorage !== "undefined" && localStorage.getItem(LOCAL_CLOUD_AUTH_KEY) === "1") {
        clearCloudAuthContext();
        listeners.forEach((notify) => notify(null));
      }
      return null;
    }

    const { data: m, error: mError } = await supabase
      .from("user_memberships")
      .select("company_id, role, region_id, zone_id, client_id, can_patrol, is_platform_admin, is_active")
      .eq("user_id", user.id)
      .maybeSingle();

    // H1: Because RLS hides is_active = false rows from user_memberships, a successful query
    // returning 0 rows means the membership was revoked or removed. Wipe local company data
    // and sign out immediately. Never revoke on a network error/timeout (mError).
    if (mError) {
      return getAuthContext();
    }
    const row = Array.isArray(m) ? m[0] : m;
    if (!row || (Array.isArray(m) && m.length === 0) || (row as { is_active?: boolean }).is_active !== true) {
      await wipeLocalCompanyData();
      await signOutUser({ skipFlush: true, isRevocation: true });
      return null;
    }

    const isAdmin = Boolean(row.is_platform_admin);
    const membership: Membership = {
      companyId: row.company_id,
      role: row.role as Role,
      regionId: row.region_id,
      zoneId: row.zone_id,
      clientId: row.client_id,
      canPatrol: row.can_patrol,
      isPlatformAdmin: isAdmin,
    };

    const { data: regs } = await supabase.from("regions").select("id, name");
    const { data: zns } = await supabase.from("zones").select("id, region_id, name");

    const context: AuthContext = {
      userId: user.id,
      email: user.email ?? "",
      membership,
      regions: (regs ?? []).map((r: any) => ({ id: r.id, name: r.name })),
      zones: (zns ?? []).map((z: any) => ({ id: z.id, regionId: z.region_id, name: z.name })),
      isSupabaseAuthenticated: true,
      isPlatformAdmin: isAdmin,
    };

    setCloudAuthContext(
      membership.role,
      membership.regionId ?? null,
      membership.zoneId ?? null,
      membership.companyId,
      membership.clientId ?? null,
      isAdmin,
    );
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOCAL_CLOUD_AUTH_EMAIL, context.email);
      localStorage.setItem(LOCAL_CLOUD_AUTH_USER, user.id);
      localStorage.setItem(LAST_ONLINE_VERIFIED_KEY, new Date().toISOString());
      localStorage.setItem(LOCAL_CLOUD_AUTH_REGIONS, JSON.stringify(context.regions));
      localStorage.setItem(LOCAL_CLOUD_AUTH_ZONES, JSON.stringify(context.zones));
    }
    current = context;
    listeners.forEach((notify) => notify(context));
    return context;
  } catch {
    // On transient network error, never elevate privileges from localStorage.
    return getAuthContext();
  }
}

export function subscribeToAuth(callback: (auth: AuthContext | null) => void) {
  listeners.add(callback);
  if (supabase) {
    if (typeof localStorage !== "undefined" && localStorage.getItem(LOCAL_CLOUD_AUTH_KEY) === "1") {
      void verifyAndRestoreSession();
    }
    const { data } = supabase.auth.onAuthStateChange((event, _session) => {
      if (event === "SIGNED_OUT") {
        clearCloudAuthContext();
        callback(null);
        return;
      }
      current = null; // force re-fetch
      void verifyAndRestoreSession();
    });
    return () => {
      listeners.delete(callback);
      data.subscription.unsubscribe();
    };
  }
  return () => {
    listeners.delete(callback);
  };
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


