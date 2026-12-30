import { useEffect, useState } from "react";
import { getAuthContext, setLocalRole, signOutUser, isSupabaseAuthenticated, isLocalDemoMode, regionName, zoneName, type Role, activateDemoSandbox } from "../../lib/auth";
import { CloudLoginModal } from "./CloudLoginModal";
import { GuardPortal } from "../guard/GuardPortal";

type Mode = "menu" | "cloud" | "guard" | "roles";

export function RoleAuthModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("menu");
  const ctx = getAuthContext();
  const supabaseAuth = isSupabaseAuthenticated();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (mode === "cloud") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Staff Cloud Sign In">
        <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white p-6 shadow-xl">
          <CloudLoginModal onClose={() => { setMode("menu"); onClose(); }} />
        </div>
      </div>
    );
  }

  if (mode === "guard") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Guard Portal">
        <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-xl my-8">
          <GuardPortal onExit={() => { setMode("menu"); onClose(); }} />
        </div>
      </div>
    );
  }

  if (mode === "roles") {
    // Demo Role Switcher is ONLY available in unauthenticated local Demo Sandbox mode.
    // Supabase-authenticated users must sign out before switching roles — they cannot
    // elevate SUPERVISOR/MANAGER to DIRECTOR from this modal.
    if (supabaseAuth || !isLocalDemoMode()) {
      onClose();
      return null;
    }
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Select Demo Role">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-4">
          <h3 className="text-lg font-bold text-navy-950">Select Demo Role</h3>
          <p className="text-xs text-slate-500">Demo Sandbox only — available while not signed into Supabase.</p>
          <div className="grid grid-cols-1 gap-2">
            {[
              { role: "DIRECTOR" as Role, label: "Director (Full Regional & Zone Access)", desc: "Sees all regions & zones, override tools" },
              { role: "REGIONAL_MANAGER" as Role, label: "Regional Manager", desc: "Manages Kampala Central region" },
              { role: "MANAGER" as Role, label: "Manager (Operations)", desc: "Site management, rostering & dispatch" },
              { role: "SUPERVISOR" as Role, label: "Supervisor", desc: "Field check-ins & post inspections" },
              { role: "CLIENT" as Role, label: "Client Portal User", desc: "View site compliance & reports" },
              { role: "GUARD" as Role, label: "Guard", desc: "Patrol & checkpoint scan view" },
            ].map((item) => (
              <button
                key={item.role}
                onClick={() => {
                  setLocalRole(item.role, "reg-kampala", "zn-ntinda");
                  onClose();
                }}
                className="text-left rounded-xl border border-slate-200 p-3 hover:border-navy-950 hover:bg-slate-50 transition"
              >
                <p className="font-semibold text-sm text-navy-950">{item.label}</p>
                <p className="text-xs text-slate-500">{item.desc}</p>
              </button>
            ))}
          </div>
          <button
            onClick={() => setMode("menu")}
            className="w-full py-2 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700"
          >
            &larr; Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Sign In and Role Management">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-navy-950">Sign In &amp; Role Management</h3>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] rounded-full text-slate-600 hover:bg-slate-100 hover:text-navy-950 text-base font-semibold"
          >
            ✕
          </button>
        </div>

        {ctx ? (
          <div className="space-y-3 rounded-2xl bg-slate-50 p-4 border border-slate-200">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 animate-pulse"></span>
              <p className="text-sm font-bold text-navy-950">{ctx.membership?.role ?? "Active User"} {supabaseAuth ? "• Signed in (Supabase)" : "• Demo"}</p>
            </div>
            <p className="text-xs text-slate-600">Email/User: {ctx.email}</p>
            <p className="text-xs text-slate-600">
              Region: {regionName(ctx.membership?.regionId ?? null)} • Zone: {zoneName(ctx.membership?.zoneId ?? null)}
            </p>
            <div className="pt-2 flex gap-2">
              {/* Switch Role is disabled/hidden when Supabase-authenticated — only local demo sandbox users may switch roles via 1-tap Demo Role Switcher. */}
              {!supabaseAuth && (
                <button
                  onClick={() => setMode("roles")}
                  disabled={supabaseAuth}
                  className="flex-1 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-2"
                  aria-disabled={supabaseAuth}
                  title={supabaseAuth ? "Switch role locked — sign out first" : "Switch demo role"}
                >
                  {supabaseAuth
                    ? "Switch Role (locked — sign out first)"
                    : (
                      <>
                        <span>👤</span> Switch Role
                      </>
                    )}
                </button>
              )}
              <button
                onClick={async () => {
                  await signOutUser();
                  onClose();
                }}
                className="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl font-semibold text-xs"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              onClick={() => setMode("cloud")}
              className="w-full py-3 rounded-2xl bg-navy-950 text-white font-semibold text-sm shadow-md hover:bg-navy-900 flex items-center justify-center gap-2"
            >
              <span>☁️</span> Management, Supervisor &amp; Client Sign-In
            </button>
            <button
              onClick={() => setMode("guard")}
              className="w-full py-3 rounded-2xl bg-emerald-600 text-white font-semibold text-sm shadow-md hover:bg-emerald-700 flex items-center justify-center gap-2"
            >
              <span>🛡️</span> Guard / Askari PIN Login
            </button>
            {import.meta.env.VITE_ENABLE_DEMO_SANDBOX === 'true' && (
            <button
              onClick={() => {
                activateDemoSandbox();
                onClose();
              }}
              className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-navy-950 font-semibold text-sm shadow-sm flex items-center justify-center gap-2"
            >
              <span>🌐</span> Enter Offline Demo Sandbox
            </button>
            )}
          </div>
        )}

        <button
          onClick={onClose}
          className="w-full py-2.5 text-center text-xs text-slate-500 hover:text-navy-950 font-medium"
        >
          Close
        </button>
      </div>
    </div>
  );
}
